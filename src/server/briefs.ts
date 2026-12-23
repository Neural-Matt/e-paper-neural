import { z } from "zod";
import type { Database } from "./db";
import { actorIn } from "./flow";
import { Fact, findInsights, gather, Insight } from "./intelligence";
import { logEvent, notify } from "./notify";
import { can, scopeFor } from "./permissions";
import { dateIn, getPolicy, timeIn } from "./policy";
import { Actor, AppError, withTenant } from "./tenancy";
import { nextDue } from "./updates";

const id = z.string().min(1).max(100);
export const briefSections = { finance: "Financial performance", commercial: "Commercial performance", operations: "Operational performance", people: "People and workforce", strategy: "Strategic initiatives", projects: "Projects", risks: "Emerging risks", issues: "Flagged issues", decisions: "Pending decisions", approvals: "Pending approvals", overdue: "Overdue commitments", messages: "Important communications", deadlines: "Upcoming deadlines", documents: "Documents" } as const;
type Section = keyof typeof briefSections;
const belongs: Record<Section, (f: Fact) => boolean> = {
  finance: (f) => f.area === "finance", commercial: (f) => f.area === "commercial", operations: (f) => f.area === "operations", people: (f) => f.area === "people", strategy: (f) => f.area === "strategy", projects: (f) => f.area === "projects", risks: (f) => Boolean(f.forecast) || f.kind === "Getting worse",
  issues: (f) => f.id.startsWith("flag:"), decisions: (f) => f.kind === "Waiting for a decision", approvals: (f) => /approv/i.test(f.kind), overdue: (f) => f.kind === "Overdue commitment" || f.kind === "Reports not submitted", messages: (f) => f.area === "communication", deadlines: (f) => /^Upcoming/.test(f.kind) || f.kind === "Renewal decision", documents: (f) => f.area === "knowledge",
};
export interface BriefContent { day: string; previous: string | null; summary: string[]; health: { score: number | null; coverage: number; name: string } | null; news: Fact[]; resolved: Array<{ id: string; title: string; kind: string }>; sections: Array<{ key: Section; title: string; facts: Fact[]; more: number }>; insights: Insight[]; missing: string[]; department: string | null; index: Array<{ id: string; title: string; kind: string }> }

/** Built with the reader's own access, so two people on one schedule can receive different editions. */
export async function compose(db: Database, reader: Actor, wanted: string[], department: string | null, previous: BriefContent | null): Promise<BriefContent> {
  const all = await gather(db, reader), facts = department ? all.facts.filter((f) => f.department === department || (!f.department && ["communication", "knowledge"].includes(f.area))) : all.facts;
  const serious = facts.filter((f) => f.severity !== "info"), index = serious.map(({ id: key, title, kind }) => ({ id: key, title, kind })), before = new Set(previous?.index.map((f) => f.id)), now = new Set(facts.map((f) => f.id));
  const news = previous ? serious.filter((f) => !before.has(f.id)) : [], resolved = previous ? previous.index.filter((f) => !now.has(f.id)) : [], insights = findInsights(facts), critical = facts.filter((f) => f.severity === "critical");
  const keys = (Object.keys(briefSections) as Section[]).filter((k) => !wanted.length || wanted.includes(k));
  return {
    day: all.day, previous: previous?.day ?? null, health: department ? null : all.health, news: news.slice(0, 20), resolved: resolved.slice(0, 20), insights: insights.slice(0, 5), missing: all.missing, department, index: index.slice(0, 1000),
    summary: [
      critical.length ? `${critical.length} critical ${critical.length === 1 ? "item needs" : "items need"} attention. Most pressing: ${critical[0].title} (${critical[0].kind.toLowerCase()}).` : serious.length ? `Nothing is critical. ${serious.length} ${serious.length === 1 ? "item needs" : "items need"} watching.` : "Nothing needs your attention in the records you can open.",
      ...(previous ? [`Since the brief of ${new Date(`${previous.day}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })}: ${news.length} new, ${resolved.length} no longer showing.`] : []), ...(insights[0] ? [`${insights[0].title}. ${insights[0].recommend}`] : []), ...(all.missing.length ? [`${all.missing.length} ${all.missing.length === 1 ? "KPI has" : "KPIs have"} no current figure, so this brief is incomplete.`] : []),
    ],
    sections: keys.map((key) => { const list = facts.filter(belongs[key]); return { key, title: briefSections[key], facts: list.slice(0, 12), more: Math.max(0, list.length - 12) }; }).filter((s) => s.facts.length),
  };
}

export const scheduleSchema = z.object({ id: id.optional(), name: z.string().trim().min(1, "Name the brief.").max(120), cadence: z.enum(["daily", "weekly", "monthly", "quarterly", "annual"]), dueDay: z.number().int().min(0).max(31).default(1), time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).default("06:30"), recipients: z.array(id).max(300).default([]), sections: z.array(z.enum(Object.keys(briefSections) as [Section])).default([]), department: z.string().trim().max(200).nullable().default(null), active: z.boolean().default(true) });
export function saveSchedule(db: Database, actor: Actor, input: z.infer<typeof scheduleSchema>) {
  return withTenant(db, actor, async (tx) => {
    const people = [...new Set(input.recipients.length ? input.recipients : [actor.membershipId])], manage = can(actor.permissions, "updates.manage");
    if (!manage && (people.length !== 1 || people[0] !== actor.membershipId)) throw new AppError(403, "You can set up briefs for yourself only.", "forbidden");
    if ((await tx.query("select 1 from membership where id = any($1::text[]) and status = 'active'", [people])).length !== people.length) throw new AppError(400, "Choose active members only.");
    const values = [input.name, input.cadence, input.dueDay, input.time, people, input.sections, input.department || null, input.active];
    if (input.id) {
      const rows = await tx.query("update brief_schedule set name = $2, cadence = $3, due_day = $4, send_time = $5, recipients = $6::text[], sections = $7::text[], department = $8, active = $9 where id = $1 and (created_by = $10 or $11) returning id", [input.id, ...values, actor.membershipId, manage]);
      if (!rows.length) throw new AppError(404, "Brief not found.", "not_found");
      return { id: input.id };
    }
    const [row] = await tx.query<{ id: string }>("insert into brief_schedule(tenant_id, created_by, name, cadence, due_day, send_time, recipients, sections, department, active) values ($1, $2, $3, $4, $5, $6, $7::text[], $8::text[], $9, $10) returning id", [actor.tenantId, actor.membershipId, ...values]);
    return { id: row.id };
  });
}
export function listBriefs(db: Database, actor: Actor) {
  return withTenant(db, actor, async (tx) => ({
    editions: await tx.query(`select e.id, e.title, e.period, e.created_at as "createdAt", e.member_id = $1 as mine, m.display_name as reader, e.schedule_id as "scheduleId" from brief_edition e join membership m on m.id = e.member_id where e.member_id = $1 or $1 = any(e.shared_with) order by e.created_at desc limit 500`, [actor.membershipId]),
    schedules: await tx.query(`select id, name, cadence, due_day as "dueDay", send_time as time, recipients, sections, department, active, created_by = $1 or $2 as "canEdit" from brief_schedule where created_by = $1 or $1 = any(recipients) or $2 order by name`, [actor.membershipId, can(actor.permissions, "updates.manage")]),
  }));
}
export function readBrief(db: Database, actor: Actor, editionId: string) {
  return withTenant(db, actor, async (tx) => {
    const [e] = await tx.query<{ content: BriefContent; mine: boolean; sharedWith: string[] }>(`select e.id, e.title, e.period, e.content, e.created_at as "createdAt", e.member_id = $2 as mine, m.display_name as reader, case when e.member_id = $2 then e.shared_with else '{}' end as "sharedWith" from brief_edition e join membership m on m.id = e.member_id where e.id = $1 and (e.member_id = $2 or $2 = any(e.shared_with))`, [editionId, actor.membershipId]);
    if (!e) throw new AppError(404, "Brief not found.", "not_found");
    // Notes about the reader's own messages and approvals are not passed on when a brief is shared.
    const personal = (f: { id: string; kind: string }) => /^(messages|document):/.test(f.id) || f.kind === "Waiting for your approval";
    const content = e.mine ? e.content : { ...e.content, news: e.content.news.filter((f) => !personal(f)), resolved: e.content.resolved.filter((f) => !personal(f)), insights: e.content.insights.filter((i) => !i.evidence.some(personal)), sections: e.content.sections.map((s) => ({ ...s, facts: s.facts.filter((f) => !personal(f)) })).filter((s) => s.facts.length) };
    return { edition: { ...e, content: { ...content, index: undefined } } };
  });
}
/** Sharing passes on what the reader could see. It is the reader's own choice, goes to staff only, and is recorded. */
export function shareBrief(db: Database, actor: Actor, editionId: string, people: string[]) {
  return withTenant(db, actor, async (tx) => {
    const unique = [...new Set(people)].filter((p) => p !== actor.membershipId);
    for (const p of unique) { const m = await actorIn(tx, actor.tenantId, p); if (!m || scopeFor(m.permissions, "users", "read") !== "all") throw new AppError(400, "Choose active members of staff."); }
    const [e] = await tx.query<{ title: string }>("update brief_edition set shared_with = $3::text[] where id = $1 and member_id = $2 returning title", [editionId, actor.membershipId, unique]);
    if (!e) throw new AppError(404, "Brief not found.", "not_found");
    await logEvent(tx, actor.tenantId, actor.membershipId, "brief_edition", editionId, "shared", { with: unique });
    for (const to of unique) await notify(tx, actor.tenantId, { to, kind: "brief_shared", category: "updates", title: `${actor.name} shared a brief with you: ${e.title}`, link: `/briefs?id=${editionId}`, key: `brief:${editionId}:shared` });
    return {};
  });
}
/** Runs outside the reminder scan, because each edition reads with its own reader's access. */
export async function runBriefs(db: Database, tenantId: string, now: Date, deadline: number, only?: { schedule: string; member: string }): Promise<number> {
  const due = await withTenant(db, { tenantId }, async (tx) => {
    const { policy, timezone } = await getPolicy(tx, tenantId), day = dateIn(timezone, now), out: Array<{ id: string; name: string; sections: string[]; department: string | null; reader: Actor; period: string; previous: BriefContent | null }> = [];
    for (const s of await tx.query<{ id: string; name: string; cadence: string; due_day: number; send_time: string; recipients: string[]; sections: string[]; department: string | null }>("select * from brief_schedule where active or $1::text is not null", [only?.schedule ?? null])) {
      if (only ? s.id !== only.schedule : timeIn(timezone, now) < s.send_time || nextDue(s, day, policy) !== day) continue;
      for (const m of only ? [only.member] : s.recipients) {
        if ((await tx.query("select 1 from brief_edition where schedule_id = $1 and member_id = $2 and period = $3", [s.id, m, day])).length) continue;
        const reader = await actorIn(tx, tenantId, m), [last] = await tx.query<{ content: BriefContent }>("select content from brief_edition where schedule_id = $1 and member_id = $2 and period < $3 order by period desc limit 1", [s.id, m, day]);
        if (reader) out.push({ ...s, reader, period: day, previous: last?.content ?? null });
      }
    }
    return out;
  });
  let made = 0;
  for (const b of due) {
    if (Date.now() > deadline) break; // The rest are still due, so the next run makes them.
    const content = await compose(db, b.reader, b.sections, b.department, b.previous);
    await withTenant(db, { tenantId }, async (tx) => {
      const [e] = await tx.query<{ id: string }>("insert into brief_edition(tenant_id, schedule_id, member_id, period, title, content) values ($1, $2, $3, $4, $5, $6::jsonb) on conflict do nothing returning id", [tenantId, b.id, b.reader.membershipId, b.period, b.name, JSON.stringify(content)]);
      if (e && await notify(tx, tenantId, { to: b.reader.membershipId, kind: "brief", category: "updates", title: `Your brief is ready: ${b.name}`, body: b.period, link: `/briefs?id=${e.id}`, key: `brief:${e.id}`, meta: { action: "Read your brief." } })) made++;
    });
  }
  return made;
}
export async function makeNow(db: Database, actor: Actor, scheduleId: string) {
  const [s] = await withTenant(db, actor, (tx) => tx.query("select 1 from brief_schedule where id = $1 and $2 = any(recipients)", [scheduleId, actor.membershipId]));
  if (!s) throw new AppError(404, "Brief not found.", "not_found");
  await runBriefs(db, actor.tenantId, new Date(), Date.now() + 30_000, { schedule: scheduleId, member: actor.membershipId });
  const [e] = await withTenant(db, actor, (tx) => tx.query<{ id: string }>("select id from brief_edition where schedule_id = $1 and member_id = $2 order by period desc limit 1", [scheduleId, actor.membershipId]));
  return { id: e?.id ?? null };
}

const line = z.object({ id, name: z.string().trim().min(1, "Name every line.").max(100), type: z.enum(["income", "cost"]), monthly: z.number().min(0).max(1e15), growth: z.number().min(-50).max(50), best: z.number().min(-100).max(500), worst: z.number().min(-100).max(500) });
export const scenarioSchema = z.object({ id: id.optional(), version: z.number().int().optional(), name: z.string().trim().min(1, "Name the scenario.").max(120), shared: z.boolean().default(false), model: z.object({ currency: z.string().regex(/^[A-Z]{3}$/), months: z.number().int().min(1).max(60), cash: z.number().min(-1e15).max(1e15), lines: z.array(line).min(1, "Add at least one line.").max(100) }) });
const mayPlan = (actor: Actor) => scopeFor(actor.permissions, "receivables", "read") !== "none";
export function saveScenario(db: Database, actor: Actor, input: z.infer<typeof scenarioSchema>) {
  return withTenant(db, actor, async (tx) => {
    if (!mayPlan(actor)) throw new AppError(403, "You need access to finance records to plan scenarios.", "forbidden");
    if (input.id) {
      const rows = await tx.query("update scenario set name = $3, model = $4::jsonb, shared = $5, version = version + 1, updated_at = now() where id = $1 and owner_id = $2 and version = $6 returning id", [input.id, actor.membershipId, input.name, JSON.stringify(input.model), input.shared, input.version ?? -1]);
      if (!rows.length) throw new AppError(409, "You can change only your own scenarios, and this one may have changed. Reload and try again.", "conflict");
      return { id: input.id };
    }
    const [s] = await tx.query<{ id: string }>("insert into scenario(tenant_id, owner_id, name, model, shared) values ($1, $2, $3, $4::jsonb, $5) returning id", [actor.tenantId, actor.membershipId, input.name, JSON.stringify(input.model), input.shared]);
    return { id: s.id };
  });
}
export const listScenarios = (db: Database, actor: Actor) => withTenant(db, actor, async (tx) => (mayPlan(actor) ? tx.query(`select s.id, s.name, s.model, s.shared, s.version, s.updated_at as "updatedAt", m.display_name as owner, s.owner_id = $1 as mine from scenario s join membership m on m.id = s.owner_id where s.owner_id = $1 or (s.shared and $2) order by s.name`, [actor.membershipId, scopeFor(actor.permissions, "receivables", "read") === "all"]) : []));
export const deleteScenario = (db: Database, actor: Actor, scenarioId: string) => withTenant(db, actor, async (tx) => { if (!(await tx.query("delete from scenario where id = $1 and owner_id = $2 returning id", [scenarioId, actor.membershipId])).length) throw new AppError(404, "Scenario not found.", "not_found"); return {}; });
