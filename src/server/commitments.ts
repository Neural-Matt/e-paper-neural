import { z } from "zod";
import type { Database, Tx } from "./db";
import { lineOf, logEvent, nextRef, notify } from "./notify";
import { addDays, isDay } from "./policy";
import { Actor, AppError, withTenant } from "./tenancy";
import { inScope, writeRecord } from "./records";
import { scopeFor } from "./permissions";

export const states = ["draft", "assigned", "awaiting_acknowledgement", "accepted", "not_started", "in_progress", "on_track", "at_risk", "blocked",
  "pending_review", "pending_approval", "completed", "verified_closed", "reopened", "cancelled", "deferred"] as const;
export type State = (typeof states)[number];
export const finished: State[] = ["completed", "verified_closed", "cancelled"];
/** Handed in and waiting for someone else, so the owner is no longer chased. */
export const submitted: State[] = ["pending_review", "pending_approval"];
const unagreed: State[] = ["draft", "assigned", "awaiting_acknowledgement"];

/** The five-value status the original screens use. */
export const simpleStatus = (s: State) =>
  s === "blocked" ? "Blocked" : finished.includes(s) ? "Completed" : ["in_progress", "on_track", "at_risk", ...submitted].includes(s) ? "In Progress" : "Open";

export interface Commitment {
  record_id: string; ref: string; state: State; assigned_by: string | null; assigned_at: string; acknowledged_at: string | null;
  original_due: string | null; due_changes: number; evidence_required: boolean; approver_id: string | null; escalate_to: string | null;
  contributors: string[]; depends_on: string[]; recurrence: string | null; submitted_at: string | null; completed_at: string | null; verified_at: string | null; verified_by: string | null;
}
type Data = Record<string, unknown>;
interface Existing { data: Data; owner_id: string | null; department: string | null; deleted: boolean }

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const link = (id: string) => `/commitments?id=${encodeURIComponent(id)}`;
const meta = (c: { ref: string; state: string }, data: Data, action: string) => ({ ref: c.ref, status: c.state, priority: str(data.priority), due: str(data.dueDate).slice(0, 10), action });
const participantsOf = (c: Pick<Commitment, "assigned_by" | "approver_id" | "escalate_to" | "contributors">) => [...new Set([c.assigned_by, c.approver_id, c.escalate_to, ...c.contributors].filter((v): v is string => Boolean(v)))];
const hasEvidence = (data: Data) => Array.isArray(data.evidence) && data.evidence.length > 0;

async function load(tx: Tx, id: string) {
  const [c] = await tx.query<Commitment>("select * from commitment where record_id = $1 for update", [id]);
  return c;
}

/** Where finished work goes next: approver, then assigner, then straight to completed when it was self-assigned. */
async function finishState(tx: Tx, c: Commitment, data: Data, ownerId: string | null, actor: Actor): Promise<State> {
  if (c.evidence_required && !hasEvidence(data)) throw new AppError(400, "Add supporting evidence before closing this commitment.", "evidence_required");
  if (c.depends_on.length) {
    const open = await tx.query("select ref from commitment where record_id = any($1::text[]) and state not in ('completed', 'verified_closed', 'cancelled')", [c.depends_on]);
    if (open.length) throw new AppError(400, `Finish what this depends on first: ${open.map((o) => o.ref).join(", ")}.`, "dependency_open");
  }
  if (c.approver_id && c.approver_id !== actor.membershipId) return "pending_approval";
  if (ownerId === actor.membershipId && c.assigned_by && c.assigned_by !== ownerId) return "pending_review";
  return ownerId === actor.membershipId ? "completed" : "verified_closed";
}

const stamps = (state: State, actor: Actor) => ({
  submitted: submitted.includes(state), completed: finished.includes(state) && state !== "cancelled", verified: state === "verified_closed" ? actor.membershipId : null,
});

async function setState(tx: Tx, c: Commitment, state: State, actor: Actor) {
  const s = stamps(state, actor);
  await tx.query(
    `update commitment set state = $2, submitted_at = case when $3 then now() else submitted_at end, completed_at = case when $4 then coalesce(completed_at, now()) end,
       verified_at = case when $5::text is not null then now() end, verified_by = $5 where record_id = $1`, [c.record_id, state, s.submitted, s.completed, s.verified]);
}

/** Tells whoever must act next that work was handed in, or the owner that it was accepted. */
async function announceFinish(tx: Tx, actor: Actor, c: Commitment, data: Data, ownerId: string | null, state: State) {
  const reviewer = state === "pending_approval" ? c.approver_id : state === "pending_review" ? c.assigned_by : null;
  const stamp = Date.now();
  if (reviewer) await notify(tx, actor.tenantId, { to: reviewer, kind: state, category: "approvals", title: `Ready for your review: ${str(data.title)}`, body: `${actor.name} has finished ${c.ref}.`, link: link(c.record_id), key: `finish:${c.record_id}:${stamp}`, meta: meta({ ...c, state }, data, "Check the work, then verify it or send it back.") });
  else if (state === "verified_closed" && ownerId && ownerId !== actor.membershipId) await notify(tx, actor.tenantId, { to: ownerId, kind: "verified", category: "tasks", title: `Verified and closed: ${str(data.title)}`, link: link(c.record_id), key: `finish:${c.record_id}:${stamp}`, email: false });
}

async function announceAssignment(tx: Tx, actor: Actor, c: { record_id: string; ref: string; state: string }, data: Data, ownerId: string, previous?: string | null) {
  await notify(tx, actor.tenantId, {
    to: ownerId, kind: "assigned", category: "tasks", title: `New commitment from ${actor.name}: ${str(data.title)}`, body: data.dueDate ? `Due ${str(data.dueDate).slice(0, 10)}. Please confirm you have received it.` : "Please confirm you have received it.",
    link: link(c.record_id), key: `assign:${c.record_id}:${Date.now()}`, critical: data.priority === "Critical", meta: meta(c, data, "Accept the commitment, or say why you cannot."),
  });
  if (previous && previous !== actor.membershipId && previous !== ownerId) {
    await notify(tx, actor.tenantId, { to: previous, kind: "reassigned", category: "tasks", title: `No longer yours: ${str(data.title)}`, body: `${actor.name} gave ${c.ref} to someone else.`, link: "/commitments", key: `unassign:${c.record_id}:${Date.now()}`, meta: { ref: c.ref } });
  }
}

/**
 * Applies commitment rules to an ordinary save of an action, so the original screens cannot sidestep them.
 * Adjusts `data` before it is stored; the returned function runs after the record exists.
 */
export async function planAction(tx: Tx, actor: Actor, id: string, current: Existing | undefined, ownerId: string | null, data: Data, quiet: boolean) {
  const c = current ? await load(tx, id) : undefined;
  const wanted = str(data.status);
  const mine = ownerId === actor.membershipId;
  // What was agreed, and its evidence, change only through the commitment's own steps.
  for (const key of ["description", "criteria", "outcome", "dueTime", "startDate", "estimate", "actual", "progress", "evidence", "checklist"]) {
    if (current && current.data[key] !== undefined) data[key] = current.data[key];
    else delete data[key];
  }

  if (!c) {
    const imported: State | null = wanted === "Completed" ? "completed" : wanted === "Blocked" ? "blocked" : wanted === "In Progress" ? "in_progress" : null;
    const state: State = imported ?? (!ownerId ? "draft" : mine ? "accepted" : quiet ? "assigned" : "awaiting_acknowledgement");
    const ref = await nextRef(tx, actor.tenantId, "TB");
    Object.assign(data, { workflow: state, ref, status: simpleStatus(state) });
    return {
      participants: [actor.membershipId],
      after: async () => {
        await tx.query(
          `insert into commitment(tenant_id, record_id, ref, state, assigned_by, original_due, acknowledged_at, completed_at)
           values ($1, $2, $3, $4, $5, $6, case when $7 then now() end, case when $8 then now() end)`,
          [actor.tenantId, id, ref, state, actor.membershipId, isDay(str(data.dueDate).slice(0, 10)) ? str(data.dueDate).slice(0, 10) : null, mine, state === "completed"]);
        await logEvent(tx, actor.tenantId, actor.membershipId, "actions", id, "created", { owner: str(data.owner), due: str(data.dueDate) });
        if (state === "awaiting_acknowledgement" && ownerId) await announceAssignment(tx, actor, { record_id: id, ref, state }, data, ownerId);
      },
    };
  }

  const before = current!;
  const oldDue = str(before.data.dueDate).slice(0, 10), due = str(data.dueDate).slice(0, 10);
  const selfMade = c.assigned_by === actor.membershipId && before.owner_id === actor.membershipId;
  if (due !== oldDue && !unagreed.includes(c.state) && !selfMade && !before.deleted) {
    throw new AppError(400, "This deadline has been agreed. Open the commitment to change it and give a reason.", "reason_required");
  }
  const reassigned = ownerId !== before.owner_id;
  let state = c.state;
  if (reassigned) state = !ownerId ? "draft" : mine ? "accepted" : "awaiting_acknowledgement";
  else if (wanted && wanted !== "Overdue" && wanted !== simpleStatus(c.state)) {
    if (c.state === "verified_closed" && mine && !selfMade) throw new AppError(403, "This was verified and closed. Ask the person who assigned it to reopen it.", "forbidden");
    state = wanted === "Completed" ? await finishState(tx, c, data, ownerId, actor) : wanted === "Blocked" ? "blocked" : wanted === "In Progress" ? "in_progress" : finished.includes(c.state) ? "reopened" : "not_started";
  }
  Object.assign(data, { workflow: state, ref: c.ref, status: simpleStatus(state) });
  const participants = participantsOf(reassigned ? { ...c, assigned_by: actor.membershipId } : c);
  return {
    participants,
    after: async () => {
      if (state !== c.state) {
        await setState(tx, c, state, actor);
        await logEvent(tx, actor.tenantId, actor.membershipId, "actions", id, "state", { from: c.state, to: state });
      }
      if (mine && !c.acknowledged_at) await tx.query("update commitment set acknowledged_at = now() where record_id = $1", [id]);
      if (due !== oldDue) {
        await tx.query("update commitment set due_changes = due_changes + 1, original_due = coalesce(original_due, $2) where record_id = $1", [id, oldDue || due]);
        await logEvent(tx, actor.tenantId, actor.membershipId, "actions", id, "deadline", { from: oldDue, to: due });
      }
      if (reassigned) {
        await tx.query("update commitment set assigned_by = $2, assigned_at = now(), acknowledged_at = case when $3 then now() end where record_id = $1", [id, actor.membershipId, mine]);
        await logEvent(tx, actor.tenantId, actor.membershipId, "actions", id, "reassigned", { from: str(before.data.owner), to: str(data.owner) });
        if (ownerId && !mine) await announceAssignment(tx, actor, { ...c, state }, data, ownerId, before.owner_id);
      } else if (state !== c.state) {
        if (state === "blocked") await announceTrouble(tx, actor, c, data, ownerId, "blocked", str(data.comment));
        else await announceFinish(tx, actor, c, data, ownerId, state);
      }
    },
  };
}

async function announceTrouble(tx: Tx, actor: Actor, c: Commitment, data: Data, ownerId: string | null, state: "blocked" | "at_risk", reason: string) {
  const targets = new Set<string | null>([c.assigned_by, ownerId]);
  if (ownerId) targets.add((await lineOf(tx, ownerId)).manager);
  if (state === "blocked" && c.depends_on.length) (await tx.query<{ owner_id: string | null }>("select owner_id from record where collection = 'actions' and id = any($1::text[])", [c.depends_on])).forEach((r) => targets.add(r.owner_id));
  targets.delete(null);
  targets.delete(actor.membershipId);
  for (const to of targets) await notify(tx, actor.tenantId, { to: to!, kind: state, category: "tasks", title: `${state === "blocked" ? "Blocked" : "At risk"}: ${str(data.title)}`, body: reason, link: link(c.record_id), key: `${state}:${c.record_id}:${Date.now()}`, critical: data.priority === "Critical", meta: meta({ ...c, state }, data, "See what is needed to get this moving.") });
}

const id = z.string().min(1).max(200);
const reason = z.string().trim().min(3, "Give a reason.").max(2000);
const day = z.string().refine(isDay, "Choose a valid date.");
const names = z.array(z.string().min(1).max(100)).max(50);
const evidence = z.object({ label: z.string().trim().min(1).max(200), url: z.string().trim().max(2000).refine((u) => !u || /^https?:\/\//i.test(u), "Links must start with http:// or https://.").default("") });
const details = z.object({
  title: z.string().trim().min(1).max(300), description: z.string().max(10_000), outcome: z.string().max(4000), criteria: z.string().max(4000), priority: z.enum(["Low", "Medium", "High", "Critical"]),
  startDate: z.union([day, z.literal("")]), dueTime: z.string().regex(/^(([01]\d|2[0-3]):[0-5]\d)?$/), estimate: z.number().min(0).max(100_000).nullable(), actual: z.number().min(0).max(100_000).nullable(),
  relatedRecordId: z.string().max(200), checklist: z.array(z.object({ id: z.string().max(60), text: z.string().trim().min(1).max(500), done: z.boolean() })).max(200), evidence: z.array(evidence).max(50),
  evidenceRequired: z.boolean(), approverId: z.string().max(100).nullable(), escalateTo: z.string().max(100).nullable(), contributors: names, dependsOn: z.array(id).max(50), recurrence: z.enum(["daily", "weekly", "monthly", "quarterly"]).nullable(),
}).partial();
type Details = z.infer<typeof details>;

export const createSchema = details.required({ title: true }).extend({ owners: names.min(1, "Choose who is responsible."), dueDate: day, department: z.string().max(200).default("") });
export const actionSchema = z.discriminatedUnion("action", [
  z.object({ id, action: z.literal("accept") }),
  z.object({ id, action: z.literal("decline"), reason }),
  z.object({ id, action: z.literal("progress"), state: z.enum(["not_started", "in_progress", "on_track", "at_risk", "blocked"]), progress: z.number().int().min(0).max(100).optional(), note: z.string().trim().max(2000).default("") }),
  z.object({ id, action: z.literal("submit"), note: z.string().trim().max(2000).default("") }),
  z.object({ id, action: z.literal("verify"), note: z.string().trim().max(2000).default("") }),
  z.object({ id, action: z.literal("return"), reason }),
  z.object({ id, action: z.literal("reopen"), reason }),
  z.object({ id, action: z.literal("cancel"), reason }),
  z.object({ id, action: z.literal("defer"), reason, due: day }),
  z.object({ id, action: z.literal("deadline"), reason, due: day }),
  z.object({ id, action: z.literal("reassign"), reason, owner: z.string().min(1).max(100) }),
  z.object({ id, action: z.literal("details"), details }),
]);
export type CommitmentAction = z.infer<typeof actionSchema>;

const govern = ["title", "outcome", "criteria", "priority", "evidenceRequired", "approverId", "escalateTo", "contributors", "dependsOn", "recurrence", "dueTime"] as const;

async function applyDetails(tx: Tx, actor: Actor, c: Commitment, ownerId: string | null, d: Details): Promise<{ patch: Data; next: Commitment }> {
  const { evidenceRequired, approverId, escalateTo, contributors, dependsOn, recurrence, ...patch } = d;
  const next: Commitment = {
    ...c, evidence_required: evidenceRequired ?? c.evidence_required, approver_id: approverId === undefined ? c.approver_id : approverId, escalate_to: escalateTo === undefined ? c.escalate_to : escalateTo,
    contributors: contributors ?? c.contributors, depends_on: dependsOn ?? c.depends_on, recurrence: recurrence === undefined ? c.recurrence : recurrence,
  };
  const people = [...new Set([approverId, escalateTo, ...(contributors ?? [])].filter((v): v is string => Boolean(v)))];
  if (people.length && (await tx.query("select 1 from membership where id = any($1::text[]) and status = 'active'", [people])).length !== people.length) throw new AppError(400, "Choose active members only.");
  if (next.approver_id && next.approver_id === ownerId) throw new AppError(400, "Someone cannot approve their own work.");
  if (dependsOn?.length) {
    const seen = await tx.query<{ record_id: string }>(
      `with recursive down as (select record_id, depends_on from commitment where record_id = any($1::text[]) union select c.record_id, c.depends_on from commitment c join down d on c.record_id = any(d.depends_on)) select record_id from down`, [dependsOn]);
    if (seen.some((s) => s.record_id === c.record_id) || dependsOn.includes(c.record_id)) throw new AppError(400, "These would depend on each other.");
    // Only link to work the person can already see.
    const visible = await tx.query<Existing & { participants: string[] }>("select owner_id, department, participants from record where collection = 'actions' and id = any($1::text[]) and deleted_at is null", [dependsOn]);
    if (visible.length !== new Set(dependsOn).size || !visible.every((r) => inScope(actor, scopeFor(actor.permissions, "actions", "read"), r, true))) throw new AppError(404, "Dependency not found.", "not_found");
  }
  await tx.query("update commitment set evidence_required = $2, approver_id = $3, escalate_to = $4, contributors = $5::text[], depends_on = $6::text[], recurrence = $7 where record_id = $1",
    [c.record_id, next.evidence_required, next.approver_id, next.escalate_to, next.contributors, next.depends_on, next.recurrence]);
  return { patch, next };
}

/** Creates one commitment for each owner. */
export function createCommitments(db: Database, actor: Actor, input: z.infer<typeof createSchema>) {
  return withTenant(db, actor, (tx) => createIn(tx, actor, input));
}
export async function createIn(tx: Tx, actor: Actor, { owners, dueDate, department, ...rest }: z.infer<typeof createSchema>, source: Data = {}) {
  const people = await tx.query<{ id: string; name: string; unit: string | null }>("select m.id, m.display_name as name, o.name as unit from membership m left join org_unit o on o.id = m.org_unit_id where m.id = any($1::text[]) and m.status = 'active'", [owners]);
  if (people.length !== new Set(owners).size) throw new AppError(400, "Choose active members only.");
  const made: Array<{ id: string; ref: string }> = [];
  for (const person of people) {
    const record = await writeRecord(tx, actor, "actions", { title: rest.title, owner: person.name, department: department || person.unit || "", dueDate, priority: rest.priority ?? "Medium", status: "Open", story: "", impact: rest.outcome ?? "", comment: "", createdAt: new Date().toISOString(), ...source });
    const c = await load(tx, record.id);
    const { patch, next } = await applyDetails(tx, actor, c, person.id, rest);
    await tx.query("update record set data = data || $2::jsonb, participants = $3::text[] where collection = 'actions' and id = $1", [record.id, JSON.stringify(patch), participantsOf(next)]);
    made.push({ id: record.id, ref: c.ref });
  }
  return { created: made };
}

/** Deleting must not be a way out of work that someone else assigned. */
export async function assertDeletable(tx: Tx, actor: Actor, recordId: string, ownerId: string | null) {
  const c = await load(tx, recordId);
  if (c && ownerId === actor.membershipId && c.assigned_by && c.assigned_by !== actor.membershipId) {
    throw new AppError(403, "Someone else assigned this to you. Decline it, or ask them to cancel it.", "forbidden");
  }
}

/** One formal step on a commitment. Who may take it depends on their part in it, not only on their role. */
export function actOnCommitment(db: Database, actor: Actor, input: CommitmentAction) {
  return withTenant(db, actor, async (tx) => {
    const [row] = await tx.query<Existing & { participants: string[] }>("select data, owner_id, department, participants, false as deleted from record where collection = 'actions' and id = $1 and deleted_at is null for update", [input.id]);
    if (!row || !inScope(actor, scopeFor(actor.permissions, "actions", "read"), row, true)) throw new AppError(404, "Commitment not found.", "not_found");
    const c = await load(tx, input.id);
    if (!c) throw new AppError(404, "Commitment not found.", "not_found");
    const owner = row.owner_id === actor.membershipId;
    const self = owner && (!c.assigned_by || c.assigned_by === actor.membershipId);
    const boss = self || c.assigned_by === actor.membershipId || (!owner && inScope(actor, scopeFor(actor.permissions, "actions", "write"), row));
    const need = (ok: boolean, message: string) => { if (!ok) throw new AppError(403, message, "forbidden"); };
    const from = (...allowed: State[]) => { if (!allowed.includes(c.state)) throw new AppError(409, "This commitment has moved on. Refresh to see its current status.", "wrong_state"); };
    const data = { ...row.data };
    let state: State = c.state, ownerId = row.owner_id, participants = row.participants;
    const log = (kind: string, detail: Record<string, unknown> = {}) => logEvent(tx, actor.tenantId, actor.membershipId, "actions", c.record_id, kind, detail);
    const tell = (to: string | null, kind: string, title: string, body: string, action: string) =>
      to && to !== actor.membershipId ? notify(tx, actor.tenantId, { to, kind, category: "tasks", title: `${title}: ${str(data.title)}`, body, link: link(c.record_id), key: `${kind}:${c.record_id}:${Date.now()}`, meta: meta({ ...c, state }, data, action) }) : false;

    switch (input.action) {
      case "accept":
        need(owner, "Only the person responsible can accept this.");
        from("awaiting_acknowledgement", "assigned", "reopened");
        state = "accepted";
        await log("accepted");
        break;
      case "decline":
        need(owner && !self, "Only the person responsible can decline this.");
        from("awaiting_acknowledgement", "assigned");
        state = "assigned";
        await log("declined", { reason: input.reason });
        await tell(c.assigned_by, "declined", "Declined", `${actor.name}: ${input.reason}`, "Reassign it, change it or cancel it.");
        break;
      case "progress":
        need(owner || boss || c.contributors.includes(actor.membershipId), "You are not working on this commitment.");
        if (finished.includes(c.state) || submitted.includes(c.state)) from();
        if (["blocked", "at_risk"].includes(input.state) && !input.note) throw new AppError(400, "Say what is in the way.");
        state = input.state;
        if (input.progress !== undefined) data.progress = input.progress;
        if (input.note) data.comment = input.note;
        await log("progress", { from: c.state, to: state, progress: input.progress, note: input.note });
        if (state !== c.state && (state === "blocked" || state === "at_risk")) await announceTrouble(tx, actor, c, data, ownerId, state, input.note);
        break;
      case "submit":
        need(owner || boss, "Only the person responsible can hand this in.");
        if (finished.includes(c.state) || submitted.includes(c.state)) from();
        state = await finishState(tx, c, data, ownerId, actor);
        data.progress = 100;
        if (input.note) data.comment = input.note;
        await log("submitted", { to: state, note: input.note });
        await announceFinish(tx, actor, c, data, ownerId, state);
        break;
      case "verify":
        from("pending_review", "pending_approval", "completed");
        need(!owner || self, "Someone else must verify your work.");
        need(c.state === "pending_approval" ? c.approver_id === actor.membershipId : boss, "You are not the reviewer.");
        state = "verified_closed";
        await log("verified", { note: input.note });
        await announceFinish(tx, actor, c, data, ownerId, state);
        break;
      case "return":
        from("pending_review", "pending_approval");
        need(!owner && (c.state === "pending_approval" ? c.approver_id === actor.membershipId : boss), "You are not the reviewer.");
        state = "reopened";
        await log("returned", { reason: input.reason });
        await tell(ownerId, "returned", "Sent back", `${actor.name}: ${input.reason}`, "Make the changes, then hand it in again.");
        break;
      case "reopen":
        from(...finished);
        need(boss || (owner && c.state === "completed"), "Ask the person who assigned this to reopen it.");
        state = "reopened";
        await log("reopened", { reason: input.reason });
        await tell(ownerId, "reopened", "Reopened", `${actor.name}: ${input.reason}`, "Pick this up again.");
        break;
      case "cancel":
        need(boss, "Only the person who assigned this can cancel it.");
        if (finished.includes(c.state)) from();
        state = "cancelled";
        await log("cancelled", { reason: input.reason });
        await tell(ownerId, "cancelled", "Cancelled", `${actor.name}: ${input.reason}`, "Nothing more is needed.");
        break;
      case "defer":
      case "deadline": {
        const oldDue = str(data.dueDate).slice(0, 10);
        if (finished.includes(c.state)) from();
        if (!boss) {
          need(owner && input.action === "deadline", "Ask the person who assigned this to change the deadline.");
          // The owner can ask, but an agreed deadline moves only when the other side agrees.
          await log("deadline_requested", { from: oldDue, to: input.due, reason: input.reason });
          await tell(c.assigned_by, "deadline_requested", `${actor.name} asks to move the deadline to ${input.due}`, input.reason, "Change the deadline if you agree.");
          return { requested: true };
        }
        data.dueDate = input.due;
        if (input.action === "defer") state = "deferred";
        await tx.query("update commitment set due_changes = due_changes + 1, original_due = coalesce(original_due, $2) where record_id = $1", [c.record_id, oldDue || input.due]);
        await log(input.action, { from: oldDue, to: input.due, reason: input.reason });
        await tell(ownerId, "deadline", `Deadline moved to ${input.due}`, `${actor.name}: ${input.reason}`, "Note the new deadline.");
        break;
      }
      case "reassign": {
        need(boss, "Only the person who assigned this can reassign it.");
        if (finished.includes(c.state)) from();
        const [person] = await tx.query<{ id: string; name: string }>("select id, display_name as name from membership where id = $1 and status = 'active'", [input.owner]);
        if (!person) throw new AppError(400, "Choose an active member.");
        if (person.id === ownerId) throw new AppError(400, "They already have this commitment.");
        if (person.id === c.approver_id) throw new AppError(400, "Someone cannot approve their own work. Change the approver first.");
        const previous = ownerId;
        ownerId = person.id;
        await log("reassigned", { from: str(data.owner), to: person.name, reason: input.reason });
        data.owner = person.name;
        state = person.id === actor.membershipId ? "accepted" : "awaiting_acknowledgement";
        await tx.query("update commitment set assigned_by = $2, assigned_at = now(), acknowledged_at = null where record_id = $1", [c.record_id, actor.membershipId]);
        participants = participantsOf({ ...c, assigned_by: actor.membershipId });
        // Someone with narrower rights may give work away only inside their own reach.
        if (!inScope(actor, scopeFor(actor.permissions, "actions", "write"), { owner_id: ownerId, department: row.department })) throw new AppError(403, "You can only assign work within your department.", "forbidden");
        if (person.id !== actor.membershipId) await announceAssignment(tx, actor, { ...c, state }, data, person.id, previous);
        break;
      }
      case "details": {
        need(owner || boss, "You cannot edit this commitment.");
        if (!boss && govern.some((k) => input.details[k] !== undefined)) throw new AppError(403, "Only the person who assigned this can change what was agreed.", "forbidden");
        if (c.state === "verified_closed") from();
        const { patch, next } = await applyDetails(tx, actor, c, ownerId, input.details);
        Object.assign(data, patch);
        participants = participantsOf(next);
        await log("edited", { fields: Object.keys(input.details) });
        break;
      }
    }
    if (state !== c.state) await setState(tx, c, state, actor);
    if (ownerId === actor.membershipId) await tx.query("update commitment set acknowledged_at = coalesce(acknowledged_at, now()) where record_id = $1 and state <> 'assigned'", [c.record_id]);
    Object.assign(data, { workflow: state, status: simpleStatus(state), updatedAt: new Date().toISOString() });
    await tx.query("update record set data = $2::jsonb, owner_id = $3, participants = $4::text[], updated_by = $5, updated_at = now(), version = version + 1 where collection = 'actions' and id = $1", [c.record_id, JSON.stringify(data), ownerId, participants, actor.membershipId]);
    return { state };
  });
}

/** Commitments the actor may see. Overdue and at-risk are worked out here, so no status can hide a missed deadline. */
export function listCommitments(db: Database, actor: Actor) {
  const scope = scopeFor(actor.permissions, "actions", "read");
  const write = scopeFor(actor.permissions, "actions", "write");
  return withTenant(db, actor, async (tx) => (await tx.query<Data & { id: string; ref: string; state: State; data: Data; ownerId: string | null; department: string | null; assignedBy: string | null }>(
    `select r.id, r.version, r.data, r.owner_id as "ownerId", r.department, c.ref, c.state, c.assigned_by as "assignedBy", c.assigned_at as "assignedAt", c.acknowledged_at as "acknowledgedAt",
       c.original_due as "originalDue", c.due_changes as "dueChanges", c.evidence_required as "evidenceRequired", c.approver_id as "approverId", c.escalate_to as "escalateTo", c.contributors, c.depends_on as "dependsOn",
       c.recurrence, c.completed_at as "completedAt", c.verified_at as "verifiedAt", c.verified_by as "verifiedBy",
       (c.state not in ('completed', 'verified_closed', 'cancelled') and r.data->>'dueDate' <> '' and
         left(r.data->>'dueDate', 10) || ' ' || coalesce(nullif(r.data->>'dueTime', ''), '24:00') <= to_char(now() at time zone t.timezone, 'YYYY-MM-DD HH24:MI')) as overdue
     from record r join commitment c on c.record_id = r.id join tenant t on t.id = r.tenant_id
     where r.collection = 'actions' and r.deleted_at is null and ($1 = 'all' or ($1 <> 'none' and (r.owner_id = $2 or $2 = any(r.participants))) or ($1 = 'department' and r.department = any($3::text[])))
     order by r.data->>'dueDate', c.ref limit 5000`, [scope, actor.membershipId, actor.departments])).map((c) => ({
    ...c,
    /** Whether the caller may change what was agreed. Same rule as actOnCommitment. */
    manages: c.assignedBy === actor.membershipId || (c.ownerId === actor.membershipId ? !c.assignedBy : inScope(actor, write, { owner_id: c.ownerId, department: c.department })),
  })));
}

export function commitmentHistory(db: Database, actor: Actor, recordId: string) {
  return withTenant(db, actor, async (tx) => {
    const [row] = await tx.query<Existing & { participants: string[] }>("select owner_id, department, participants from record where collection = 'actions' and id = $1 and deleted_at is null", [recordId]);
    if (!row || !inScope(actor, scopeFor(actor.permissions, "actions", "read"), row, true)) throw new AppError(404, "Commitment not found.", "not_found");
    return tx.query(`select e.id::text as id, e.kind, m.display_name as actor, e.detail, e.at from record_event e left join membership m on m.id = e.actor_id where e.collection = 'actions' and e.record_id = $1 order by e.id desc limit 500`, [recordId]);
  });
}

const step = (date: string, every: string) => {
  if (every === "daily") return addDays(date, 1);
  if (every === "weekly") return addDays(date, 7);
  const [y, m, d] = date.split("-").map(Number);
  const months = m - 1 + (every === "quarterly" ? 3 : 1);
  // The 31st becomes the last day of a shorter month.
  const last = new Date(Date.UTC(y, months + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, months, Math.min(d, last))).toISOString().slice(0, 10);
};

/** Creates the next occurrence of repeating commitments once the current one falls due. */
export async function createRecurring(tx: Tx, tenantId: string, today: string) {
  const due = await tx.query<Commitment & { data: Data; owner_id: string | null; department: string | null; participants: string[] }>(
    `select c.*, r.data, r.owner_id, r.department, r.participants from commitment c join record r on r.collection = 'actions' and r.id = c.record_id
     where c.recurrence is not null and not c.recurred and c.state <> 'cancelled' and r.deleted_at is null and left(r.data->>'dueDate', 10) <= $1 for update of c skip locked`, [today]);
  for (const c of due) {
    const old = str(c.data.dueDate).slice(0, 10);
    if (!isDay(old)) continue;
    let next = step(old, c.recurrence!);
    // After an outage, continue from the present instead of creating a pile of missed ones.
    while (next < today) next = step(next, c.recurrence!);
    const recordId = `${c.record_id.split("~")[0].slice(0, 180)}~${next}`;
    const ref = await nextRef(tx, tenantId, "TB");
    const checklist = Array.isArray(c.data.checklist) ? (c.data.checklist as Data[]).map((i) => ({ ...i, done: false })) : [];
    const data = { ...c.data, id: recordId, dueDate: next, status: "Open", workflow: "awaiting_acknowledgement", ref, progress: 0, comment: "", evidence: [], checklist, createdAt: new Date().toISOString(), calendar: undefined };
    const made = await tx.query("insert into record(tenant_id, collection, id, data, owner_id, department, participants, created_by) values ($1, 'actions', $2, $3::jsonb, $4, $5, $6::text[], $7) on conflict do nothing returning id", [tenantId, recordId, JSON.stringify(data), c.owner_id, c.department, c.participants, c.assigned_by]);
    await tx.query("update commitment set recurred = true where record_id = $1", [c.record_id]);
    if (!made.length) continue;
    await tx.query(`insert into commitment(tenant_id, record_id, ref, state, assigned_by, original_due, evidence_required, approver_id, escalate_to, contributors, recurrence) values ($1, $2, $3, 'awaiting_acknowledgement', $4, $5, $6, $7, $8, $9::text[], $10)`,
      [tenantId, recordId, ref, c.assigned_by, next, c.evidence_required, c.approver_id, c.escalate_to, c.contributors, c.recurrence]);
    await logEvent(tx, tenantId, null, "actions", recordId, "created", { from: c.ref, due: next });
    if (c.owner_id) await notify(tx, tenantId, { to: c.owner_id, kind: "assigned", category: "tasks", title: `Repeating commitment: ${str(c.data.title)}`, body: `Due ${next}.`, link: link(recordId), key: `assign:${recordId}`, email: false });
  }
}
