import { z } from "zod";
import type { Database, Tx } from "./db";
import { lineOf, notify } from "./notify";
import { can, scopeFor } from "./permissions";
import { addDays, dateIn, getPolicy, instant, isDay, isWorkday, Policy, timeIn } from "./policy";
import { Actor, AppError, requireCapability, withTenant } from "./tenancy";

/** What each answer means, so that reports can be combined whatever the organisation calls its questions. */
export const purposes = ["achievements", "targets", "outstanding", "blockers", "risks", "decisions", "support", "next", "evidence", "other"] as const;
const question = z.object({ key: z.string().regex(/^[a-z0-9_]{1,40}$/), label: z.string().trim().min(1).max(200), purpose: z.enum(purposes), required: z.boolean().default(false) });
export const defaultQuestions: Array<z.infer<typeof question>> = [
  { key: "achievements", label: "What was achieved?", purpose: "achievements", required: true },
  { key: "targets", label: "How did results compare with targets?", purpose: "targets", required: false },
  { key: "outstanding", label: "What is still outstanding?", purpose: "outstanding", required: false },
  { key: "blockers", label: "What is in the way?", purpose: "blockers", required: false },
  { key: "risks", label: "What risks are emerging?", purpose: "risks", required: false },
  { key: "decisions", label: "What decisions do you need?", purpose: "decisions", required: false },
  { key: "support", label: "What support do you need?", purpose: "support", required: false },
  { key: "next", label: "What will you deliver next period?", purpose: "next", required: true },
  { key: "evidence", label: "Links to supporting evidence", purpose: "evidence", required: false },
];
const id = z.string().min(1).max(100);
export const templateSchema = z.object({
  id: id.optional(), name: z.string().trim().min(1, "Name this update.").max(120), cadence: z.enum(["daily", "weekly", "monthly", "quarterly", "annual"]),
  dueDay: z.number().int().min(0).max(31), dueTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), openDays: z.number().int().min(0).max(30).default(2),
  audience: z.enum(["everyone", "heads", "unit", "people"]), unitId: id.nullable().default(null), people: z.array(id).max(500).default([]),
  questions: z.array(question).min(1).max(30).refine((q) => new Set(q.map((x) => x.key)).size === q.length, "Each question needs its own key."), active: z.boolean().default(true),
}).refine((t) => t.audience !== "unit" || t.unitId, "Choose a department.").refine((t) => t.audience !== "people" || t.people.length, "Choose who should submit it.")
  .refine((t) => t.cadence !== "weekly" || t.dueDay <= 6, "Choose a day of the week.");
type Template = { id: string; name: string; cadence: string; due_day: number; due_time: string; open_days: number; audience: string; unit_id: string | null; people: string[]; questions: Array<z.infer<typeof question>>; created_at: string };

/** The next deadline on or after `today`. Weekly uses 0 for Sunday; the others use the day of the month, ending early in short months. */
export function nextDue(t: { cadence: string; due_day: number }, today: string, policy: Policy): string {
  if (t.cadence === "daily") { let d = today; for (let i = 0; i < 400 && !isWorkday(d, policy); i++) d = addDays(d, 1); return d; }
  if (t.cadence === "weekly") return addDays(today, (t.due_day - new Date(`${today}T00:00:00Z`).getUTCDay() + 7) % 7);
  const [y, m] = today.split("-").map(Number);
  const every = t.cadence === "monthly" ? 1 : t.cadence === "quarterly" ? 3 : 12;
  for (let i = 0; i <= 12; i++) {
    const month = m - 1 + i;
    if (month % every) continue;
    const last = new Date(Date.UTC(y, month + 1, 0)).getUTCDate();
    const date = new Date(Date.UTC(y, month, Math.min(Math.max(t.due_day, 1), last))).toISOString().slice(0, 10);
    if (date >= today) return date;
  }
  return today;
}

export function saveTemplate(db: Database, actor: Actor, input: z.infer<typeof templateSchema>) {
  requireCapability(actor, "updates.manage");
  return withTenant(db, actor, async (tx) => {
    if (input.unitId && !(await tx.query("select 1 from org_unit where id = $1", [input.unitId])).length) throw new AppError(400, "Unknown department.");
    const values = [input.name, input.cadence, input.dueDay, input.dueTime, input.openDays, input.audience, input.audience === "unit" ? input.unitId : null, input.audience === "people" ? input.people : [], JSON.stringify(input.questions), input.active];
    if (input.id) {
      const rows = await tx.query("update update_template set name = $2, cadence = $3, due_day = $4, due_time = $5, open_days = $6, audience = $7, unit_id = $8, people = $9::text[], questions = $10::jsonb, active = $11 where id = $1 returning id", [input.id, ...values]);
      if (!rows.length) throw new AppError(404, "Update not found.", "not_found");
      return { id: input.id };
    }
    const [row] = await tx.query<{ id: string }>("insert into update_template(tenant_id, created_by, name, cadence, due_day, due_time, open_days, audience, unit_id, people, questions, active) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::text[], $11::jsonb, $12) returning id", [actor.tenantId, actor.membershipId, ...values]);
    return { id: row.id };
  });
}

/** Asks for updates when they open, reminds on the day, and reports missing ones once the deadline passes. */
export async function runUpdates(tx: Tx, tenantId: string, now: Date, awake: boolean): Promise<number> {
  const { policy, timezone } = await getPolicy(tx, tenantId);
  const today = dateIn(timezone, now);
  let sent = 0;
  const send = async (...args: Parameters<typeof notify>) => { if (await notify(...args)) sent++; };
  for (const t of await tx.query<Template>("select * from update_template where active")) {
    const passed = (day: string) => instant(day, t.due_time, timezone).getTime() <= now.getTime();
    let period = nextDue(t, today, policy);
    if (passed(period)) period = nextDue(t, addDays(period, 1), policy);
    if (today < addDays(period, -t.open_days)) continue;
    const people = await tx.query<{ id: string }>(
      `select m.id from membership m join role r on r.key = m.role_key left join org_unit o on o.id = m.org_unit_id where m.status = 'active' and case $1
         when 'everyone' then r.permissions->'resources'->'people'->>'read' = 'all' when 'heads' then m.role_key = 'head_of_department' or exists (select 1 from org_unit h where h.head_id = m.id)
         when 'unit' then m.org_unit_id in (with recursive tree as (select id from org_unit where id = $2 union select c.id from org_unit c join tree on c.parent_id = tree.id) select id from tree)
         else m.id = any($3::text[]) end`, [t.audience, t.unit_id, t.people]);
    for (const p of people) {
      await tx.query(`insert into update_entry(tenant_id, template_id, period, membership_id, department, due_at) select $1, $2, $3, m.id, o.name, $5 from membership m left join org_unit o on o.id = m.org_unit_id where m.id = $4 on conflict do nothing`,
        [tenantId, t.id, period, p.id, instant(period, t.due_time, timezone)]);
    }
  }
  if (!awake) return sent;
  const open = await tx.query<{ id: string; membership_id: string; name: string; due_at: string; period: string; person: string; status: string }>(
    `select e.id, e.membership_id, t.name, e.due_at, e.period, m.display_name as person, m.status from update_entry e join update_template t on t.id = e.template_id join membership m on m.id = e.membership_id where e.submitted_at is null and t.active and m.status = 'active' and e.due_at > $1::timestamptz - interval '35 days'`, [now]);
  for (const e of open) {
    const base = { category: "updates" as const, link: `/updates?id=${e.id}` };
    const due = new Date(e.due_at);
    if (due.getTime() > now.getTime()) {
      const last = e.period === today;
      await send(tx, tenantId, { ...base, to: e.membership_id, kind: "update_requested", title: `${e.name}: please submit your update`, body: `Due ${e.period} at ${timeIn(timezone, due)}.`, key: `update:${e.id}:${last ? "today" : "open"}`, email: last, meta: { due: e.period, action: "Submit your update." } });
      continue;
    }
    await send(tx, tenantId, { ...base, to: e.membership_id, kind: "update_missing", title: `Missing: ${e.name}`, body: `It was due ${e.period}.`, key: `update:${e.id}:missing`, meta: { due: e.period, action: "Submit your update." } });
    const { manager, head } = await lineOf(tx, e.membership_id);
    const boss = manager ?? head ?? policy.executiveId;
    if (boss && boss !== e.membership_id) await send(tx, tenantId, { ...base, link: "/updates?tab=reports", to: boss, kind: "update_missing", title: `${e.person} has not submitted: ${e.name}`, body: `It was due ${e.period}.`, key: `update:${e.id}:missing`, email: false });
  }
  return sent;
}

/** Whose updates the caller may read: their own, their reports', their department's, or all with the right to manage updates. */
const readable = `(e.membership_id = $1 or $2 or m.manager_id = $1 or ($3 and e.department = any($4::text[])))`;
const readArgs = (actor: Actor) => {
  const scope = scopeFor(actor.permissions, "actions", "write");
  return [actor.membershipId, can(actor.permissions, "updates.manage"), scope === "department", actor.departments];
};

export function listUpdates(db: Database, actor: Actor) {
  return withTenant(db, actor, async (tx) => ({
    mine: await tx.query(`select e.id, t.name, t.cadence, t.questions, e.period, e.due_at as "dueAt", e.answers, e.status, e.submitted_at as "submittedAt", e.submitted_at is null and e.due_at < now() as missing from update_entry e join update_template t on t.id = e.template_id where e.membership_id = $1 and (t.active or e.submitted_at is not null) order by e.submitted_at is not null, e.due_at desc limit 100`, [actor.membershipId]),
    templates: await tx.query(`select t.id, t.name, t.cadence, t.due_day as "dueDay", t.due_time as "dueTime", t.open_days as "openDays", t.audience, t.unit_id as "unitId", t.people, t.questions, t.active from update_template t where $1 order by t.name`, [can(actor.permissions, "updates.manage")]),
    periods: await tx.query(
      `select e.template_id as "templateId", t.name, e.period, count(*)::int as requested, count(e.submitted_at)::int as submitted, count(*) filter (where e.submitted_at is null and e.due_at < now())::int as missing,
         count(*) filter (where e.submitted_at > e.due_at)::int as late from update_entry e join update_template t on t.id = e.template_id join membership m on m.id = e.membership_id
       where ${readable} group by e.template_id, t.name, e.period having bool_or(e.membership_id <> $1) order by e.period desc limit 200`, readArgs(actor)),
  }));
}

export const submitSchema = z.object({ id, answers: z.record(z.string().max(40), z.string().max(8000)), status: z.enum(["on_track", "at_risk", "off_track"]).nullable(), submit: z.boolean() });
export function submitUpdate(db: Database, actor: Actor, input: z.infer<typeof submitSchema>) {
  return withTenant(db, actor, async (tx) => {
    const [e] = await tx.query<{ questions: Array<z.infer<typeof question>>; submitted_at: string | null; name: string }>("select t.questions, e.submitted_at, t.name from update_entry e join update_template t on t.id = e.template_id where e.id = $1 and e.membership_id = $2 for update of e", [input.id, actor.membershipId]);
    if (!e) throw new AppError(404, "Update not found.", "not_found");
    if (e.submitted_at) throw new AppError(409, "You have already submitted this update.", "submitted");
    const answers = Object.fromEntries(e.questions.map((q) => [q.key, (input.answers[q.key] ?? "").trim()]).filter(([, v]) => v));
    if (input.submit) {
      const missing = e.questions.find((q) => q.required && !answers[q.key]);
      if (missing) throw new AppError(400, `Please answer: ${missing.label}`);
      if (!input.status) throw new AppError(400, "Choose an overall status.");
    }
    await tx.query("update update_entry set answers = $2::jsonb, status = $3, submitted_at = case when $4 then now() end, updated_at = now() where id = $1", [input.id, JSON.stringify(answers), input.status, input.submit]);
    if (input.submit && input.status === "off_track") {
      const { manager } = await lineOf(tx, actor.membershipId);
      if (manager) await notify(tx, actor.tenantId, { to: manager, kind: "update_off_track", category: "updates", title: `${actor.name} reports off track: ${e.name}`, link: "/updates?tab=reports", key: `update:${input.id}:off`, meta: { action: "Read the update and agree what happens next." } });
    }
    return {};
  });
}

/** Facts Titan already holds about the person's work, so they do not have to type them again. */
export function updateFacts(db: Database, actor: Actor, entryId: string) {
  return withTenant(db, actor, async (tx) => {
    const [e] = await tx.query<{ since: string }>(
      `select coalesce((select max(p.due_at) from update_entry p where p.template_id = e.template_id and p.membership_id = e.membership_id and p.due_at < e.due_at),
         e.due_at - case t.cadence when 'daily' then interval '1 day' when 'weekly' then interval '7 days' when 'monthly' then interval '1 month' when 'quarterly' then interval '3 months' else interval '1 year' end) as since
       from update_entry e join update_template t on t.id = e.template_id where e.id = $1 and e.membership_id = $2`, [entryId, actor.membershipId]);
    if (!e) throw new AppError(404, "Update not found.", "not_found");
    const work = await tx.query<{ ref: string; title: string; due: string; state: string; done: boolean; reason: string | null }>(
      `select c.ref, r.data->>'title' as title, left(r.data->>'dueDate', 10) as due, c.state, c.completed_at is not null and c.completed_at >= $2 as done, r.data->>'comment' as reason
       from record r join commitment c on c.record_id = r.id where r.collection = 'actions' and r.owner_id = $1 and r.deleted_at is null and (c.state not in ('completed', 'verified_closed', 'cancelled', 'draft') or c.completed_at >= $2) order by due`, [actor.membershipId, e.since]);
    const [{ timezone }] = await tx.query<{ timezone: string }>("select timezone from tenant");
    const today = dateIn(timezone, new Date());
    const line = (w: (typeof work)[number]) => `${w.ref} ${w.title}`;
    const open = work.filter((w) => !w.done);
    return {
      facts: {
        achievements: work.filter((w) => w.done).map(line), outstanding: open.filter((w) => isDay(w.due) && w.due < today).map((w) => `${line(w)} (was due ${w.due})`),
        blockers: open.filter((w) => w.state === "blocked").map((w) => `${line(w)}${w.reason ? `: ${w.reason}` : ""}`), next: open.filter((w) => !isDay(w.due) || w.due >= today).map((w) => `${line(w)}${w.due ? ` (due ${w.due})` : ""}`),
      },
    };
  });
}

/** Combines submitted updates for one period, names what is missing, and suggests follow-ups. Uses only what people wrote. */
export function consolidate(db: Database, actor: Actor, templateId: string, period: string) {
  return withTenant(db, actor, async (tx) => {
    const rows = await tx.query<{ id: string; member_id: string; person: string; department: string | null; answers: Record<string, string>; status: string | null; submitted_at: string | null; due_at: string; questions: Array<z.infer<typeof question>>; name: string }>(
      `select e.id, e.membership_id as member_id, m.display_name as person, e.department, case when e.submitted_at is null then '{}'::jsonb else e.answers end as answers, case when e.submitted_at is null then null else e.status end as status, e.submitted_at, e.due_at, t.questions, t.name
       from update_entry e join membership m on m.id = e.membership_id join update_template t on t.id = e.template_id where ${readable} and e.template_id = $5 and e.period = $6 order by e.department nulls last, m.display_name`, [...readArgs(actor), templateId, period]);
    if (!rows.length) throw new AppError(404, "No updates to show for this period.", "not_found");
    const done = rows.filter((r) => r.submitted_at), now = Date.now();
    const sections = purposes.map((purpose) => ({
      purpose, entries: done.flatMap((r) => r.questions.filter((q) => q.purpose === purpose && r.answers[q.key]).map((q) => ({ person: r.person, department: r.department, question: q.label, text: r.answers[q.key] }))),
    })).filter((s) => s.entries.length);
    const actions = done.flatMap((r) => r.questions.filter((q) => ["blockers", "risks", "support"].includes(q.purpose) && r.answers[q.key] && (r.status !== "on_track" || q.purpose !== "support")).map((q) => ({
      title: `${q.purpose === "risks" ? "Reduce risk" : q.purpose === "blockers" ? "Remove blocker" : "Give support"}: ${r.answers[q.key].split("\n")[0].slice(0, 140)}`, ownerId: r.member_id, owner: r.person, because: q.label, urgent: r.status === "off_track",
    }))).sort((a, b) => Number(b.urgent) - Number(a.urgent));
    return {
      name: rows[0].name, period, requested: rows.length, submitted: done.length,
      missing: rows.filter((r) => !r.submitted_at).map((r) => ({ person: r.person, department: r.department, overdue: new Date(r.due_at).getTime() < now })),
      statuses: done.map((r) => ({ person: r.person, department: r.department, status: r.status, late: new Date(r.submitted_at!) > new Date(r.due_at) })), sections, suggestedActions: actions,
    };
  });
}
