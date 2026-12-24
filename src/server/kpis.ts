import { z } from "zod";
import { rate, type Rating } from "@/lib/rating";
import type { Database, Tx } from "./db";
import { lineOf, notify } from "./notify";
import { scopeFor } from "./permissions";
import { addDays, dateIn, isDay } from "./policy";
import { inScope, officialDepartment } from "./records";
import { Actor, AppError, withTenant } from "./tenancy";
import { measureSchema, measureTracker, openTracker, today } from "./trackers";

const id = z.string().min(1).max(100);
export const kpiSchema = z.object({
  id: id.optional(), version: z.number().int().optional(), name: z.string().trim().min(1, "Name the KPI.").max(150), definition: z.string().trim().max(2000).default(""), formula: z.string().trim().max(1000).default(""), unit: z.string().trim().max(20).default(""), source: z.string().trim().max(300).default(""),
  ownerId: id.nullable().default(null), department: z.string().trim().max(200).default(""), validatorId: id.nullable().default(null), frequency: z.enum(["daily", "weekly", "monthly", "quarterly", "annual"]),
  direction: z.enum(["higher", "lower"]), target: z.number(), amber: z.number(), weight: z.number().positive().max(1000).default(1), trackerId: id.nullable().default(null), trackerMeasure: measureSchema.nullable().default(null), active: z.boolean().default(true),
}).refine((k) => (k.direction === "higher" ? k.amber <= k.target : k.amber >= k.target), { message: "The amber limit is on the wrong side of the target. It goes below the target when higher is better, and above it when lower is better." })
  .refine((k) => !k.trackerId === !k.trackerMeasure, "Choose what to measure in the tracker.").refine((k) => !k.validatorId || k.validatorId !== k.ownerId, "The owner cannot validate their own figures.");

export interface Kpi { id: string; name: string; definition: string; formula: string; unit: string; source: string; owner_id: string | null; department: string | null; validator_id: string | null; frequency: string; direction: "higher" | "lower"; target: number; amber: number; weight: number; tracker_id: string | null; tracker_measure: z.infer<typeof measureSchema> | null; active: boolean; version: number }
export { rate, type Rating };

/** Percentage of target reached, from 0 to 100. Null where the target makes a percentage meaningless. */
export function achievement(value: number, k: { direction: "higher" | "lower"; target: number }): number | null {
  if (k.target < 0 || value < 0) return null;
  if (k.direction === "higher") return k.target === 0 ? null : Math.min(100, (value / k.target) * 100);
  return value <= k.target ? 100 : (k.target / value) * 100;
}

/** The start date of the period a day falls in. Weeks start on Monday. */
export function periodOf(day: string, frequency: string): string {
  const [y, m] = day.split("-");
  if (frequency === "daily") return day;
  if (frequency === "weekly") return addDays(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7));
  if (frequency === "monthly") return `${y}-${m}-01`;
  if (frequency === "quarterly") return `${y}-${String(Math.floor((Number(m) - 1) / 3) * 3 + 1).padStart(2, "0")}-01`;
  return `${y}-01-01`;
}
export const lastFullPeriod = (day: string, frequency: string) => periodOf(addDays(periodOf(day, frequency), -1), frequency);

const reads = (actor: Actor) => scopeFor(actor.permissions, "kpis", "read");
export const writes = (actor: Actor) => scopeFor(actor.permissions, "kpis", "write");
const canSee = (actor: Actor, k: Pick<Kpi, "owner_id" | "department" | "validator_id">) => k.owner_id === actor.membershipId || k.validator_id === actor.membershipId || inScope(actor, reads(actor), k);

/** Stored JSON comes back with its keys in another order, so the parts are compared one by one. */
const sameMeasure = (a: Kpi["tracker_measure"], b: Kpi["tracker_measure"]) => {
  const parts = (m: Kpi["tracker_measure"]) => JSON.stringify([m?.measure, m?.field, (m?.filters ?? []).map((f) => [f.field, f.op, f.value])]);
  return parts(a) === parts(b);
};

export function saveKpi(db: Database, actor: Actor, input: z.infer<typeof kpiSchema>) {
  return withTenant(db, actor, (tx) => saveKpiIn(tx, actor, input));
}
export async function saveKpiIn(tx: Tx, actor: Actor, input: z.infer<typeof kpiSchema>) {
  const next = { owner_id: input.ownerId, department: await officialDepartment(tx, actor, input.department) };
  if (!inScope(actor, writes(actor), next)) throw new AppError(403, "You can only manage KPIs for your own department.", "forbidden");
  const people = [...new Set([input.ownerId, input.validatorId].filter((v): v is string => Boolean(v)))];
  if (people.length && (await tx.query("select 1 from membership where id = any($1::text[]) and status = 'active'", [people])).length !== people.length) throw new AppError(400, "Choose active members only.");
  // A KPI publishes a figure from the tracker, so only someone who can open the tracker may connect it.
  const [linked] = input.id ? await tx.query<Pick<Kpi, "tracker_id" | "tracker_measure">>("select tracker_id, tracker_measure from kpi where id = $1", [input.id]) : [];
  if (input.trackerId && !(linked?.tracker_id === input.trackerId && sameMeasure(linked.tracker_measure, input.trackerMeasure))) await openTracker(tx, actor, input.trackerId, "view");
  const values = [input.name, input.definition, input.formula, input.unit, input.source, input.ownerId, next.department, input.validatorId, input.frequency, input.direction, input.target, input.amber, input.weight, input.trackerId, input.trackerMeasure && JSON.stringify(input.trackerMeasure), input.active];
  if (input.id) {
    const [old] = await tx.query<Kpi>("select * from kpi where id = $1 for update", [input.id]);
    if (!old || !canSee(actor, old)) throw new AppError(404, "KPI not found.", "not_found");
    if (!inScope(actor, writes(actor), old)) throw new AppError(403, "You cannot change this KPI.", "forbidden");
    if (input.version !== undefined && old.version !== input.version) throw new AppError(409, "Someone else changed this KPI. Reload to see the latest version.", "conflict");
    await tx.query("update kpi set name = $2, definition = $3, formula = $4, unit = $5, source = $6, owner_id = $7, department = $8, validator_id = $9, frequency = $10, direction = $11, target = $12, amber = $13, weight = $14, tracker_id = $15, tracker_measure = $16::jsonb, active = $17, version = version + 1 where id = $1", [input.id, ...values]);
    return { id: input.id };
  }
  const [row] = await tx.query<{ id: string }>("insert into kpi(tenant_id, created_by, name, definition, formula, unit, source, owner_id, department, validator_id, frequency, direction, target, amber, weight, tracker_id, tracker_measure, active) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17::jsonb, $18) returning id", [actor.tenantId, actor.membershipId, ...values]);
  return { id: row.id };
}

export const readingSchema = z.object({ kpiId: id, date: z.string().refine(isDay, "Choose a valid date."), value: z.number(), note: z.string().trim().max(2000).default(""), evidence: z.string().trim().max(2000).default("") });
export function recordReading(db: Database, actor: Actor, input: z.infer<typeof readingSchema>) {
  return withTenant(db, actor, async (tx) => {
    const [k] = await tx.query<Kpi>("select * from kpi where id = $1 and active", [input.kpiId]);
    if (!k || !canSee(actor, k)) throw new AppError(404, "KPI not found.", "not_found");
    if (k.owner_id !== actor.membershipId && !inScope(actor, writes(actor), k)) throw new AppError(403, "Only the KPI's owner or manager can enter figures.", "forbidden");
    if (k.tracker_id) throw new AppError(400, "This KPI follows its tracker. Change the tracker instead.");
    if (input.date > (await today(tx))) throw new AppError(400, "Figures cannot be entered for a future date.");
    const period = periodOf(input.date, k.frequency);
    await storeReading(tx, actor.tenantId, k, period, input.value, "manual", actor.membershipId, input.note, input.evidence);
    return { period, rating: rate(input.value, k) };
  });
}

/** Keeps the target that applied at the time. A corrected figure loses its earlier validation. */
export async function storeReading(tx: Tx, tenantId: string, k: Kpi, period: string, value: number, origin: string, by: string | null, note = "", evidence = "", tell = true) {
  const [changed] = await tx.query(
    `insert into kpi_reading(tenant_id, kpi_id, period, value, target, amber, note, evidence, origin, entered_by) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     on conflict (tenant_id, kpi_id, period) do update set value = excluded.value, target = excluded.target, amber = excluded.amber, note = excluded.note, evidence = excluded.evidence, origin = excluded.origin, entered_by = excluded.entered_by, entered_at = now(), validated_by = null, validated_at = null
     where (kpi_reading.value, kpi_reading.note, kpi_reading.evidence, kpi_reading.target, kpi_reading.amber) is distinct from (excluded.value, excluded.note, excluded.evidence, excluded.target, excluded.amber) returning period`,
    [tenantId, k.id, period, value, k.target, k.amber, note, evidence, origin, by]);
  if (tell && changed && rate(value, k) === "red" && k.owner_id) {
    const { manager } = await lineOf(tx, k.owner_id);
    for (const to of new Set([k.owner_id, manager])) if (to) await notify(tx, tenantId, { to, kind: "kpi_red", category: "system", title: `Below the agreed limit: ${k.name}`, body: `${value}${k.unit && ` ${k.unit}`} against a target of ${k.target}${k.unit && ` ${k.unit}`}.`, link: `/kpis?id=${k.id}`, key: `kpi:${k.id}:${period}:red`, meta: { action: "Explain the result and agree what to do." } });
  }
}

export function validateReading(db: Database, actor: Actor, kpiId: string, period: string) {
  return withTenant(db, actor, async (tx) => {
    const [k] = await tx.query<Kpi>("select * from kpi where id = $1", [kpiId]);
    if (!k || !canSee(actor, k)) throw new AppError(404, "KPI not found.", "not_found");
    if (k.validator_id !== actor.membershipId) throw new AppError(403, "Only the KPI's validator can confirm figures.", "forbidden");
    const rows = await tx.query("update kpi_reading set validated_by = $3, validated_at = now() where kpi_id = $1 and period = $2 and entered_by is distinct from $3 returning period", [kpiId, period, actor.membershipId]);
    if (!rows.length) throw new AppError(409, "There is no figure from someone else to confirm.", "wrong_state");
    return {};
  });
}

export interface Measured { id: string; value: number | null; period: string | null; rating: Rating | null; achievement: number | null; missing: boolean; validated: boolean }
/** Latest figure of each KPI. A figure is missing when the last full period has none, and is then never rated. */
export async function measured(tx: Tx, kpis: Kpi[]): Promise<Map<string, Measured>> {
  const now = await today(tx);
  const latest = await tx.query<{ kpi_id: string; period: string; value: number; target: number; amber: number; validated_at: string | null }>("select distinct on (kpi_id) kpi_id, period, value, target, amber, validated_at from kpi_reading where kpi_id = any($1::text[]) order by kpi_id, period desc", [kpis.map((k) => k.id)]);
  const by = new Map(latest.map((r) => [r.kpi_id, r]));
  return new Map(kpis.map((k) => {
    const r = by.get(k.id), missing = !r || r.period < lastFullPeriod(now, k.frequency);
    const against = r && { direction: k.direction, target: r.target, amber: r.amber };
    return [k.id, { id: k.id, value: r?.value ?? null, period: r?.period ?? null, missing, rating: r && !missing ? rate(r.value, against!) : null, achievement: r && !missing ? achievement(r.value, against!) : null, validated: Boolean(r?.validated_at) }];
  }));
}

export async function visibleKpis(tx: Tx, actor: Actor) {
  return (await tx.query<Kpi & { owner: string | null; validator: string | null }>("select k.*, o.display_name as owner, v.display_name as validator from kpi k left join membership o on o.id = k.owner_id left join membership v on v.id = k.validator_id where k.active order by k.department nulls first, k.name")).filter((k) => canSee(actor, k));
}
export function listKpis(db: Database, actor: Actor) {
  return withTenant(db, actor, async (tx) => {
    const kpis = await visibleKpis(tx, actor), now = await measured(tx, kpis);
    const history = await tx.query<{ kpi_id: string }>(`select r.kpi_id, r.period, r.value, r.target, r.amber, r.note, r.evidence, r.origin, r.entered_at as "enteredAt", m.display_name as "enteredBy", v.display_name as "validatedBy" from kpi_reading r left join membership m on m.id = r.entered_by left join membership v on v.id = r.validated_by where r.kpi_id = any($1::text[]) and r.period >= $2 order by r.period`, [kpis.map((k) => k.id), addDays(await today(tx), -800)]);
    return kpis.map((k) => ({ ...k, tenant_id: undefined, now: now.get(k.id), readings: history.filter((h) => h.kpi_id === k.id), can: { edit: inScope(actor, writes(actor), k), record: !k.tracker_id && (k.owner_id === actor.membershipId || inScope(actor, writes(actor), k)), validate: k.validator_id === actor.membershipId } }));
  });
}

export const scorecardSchema = z.object({
  id: id.optional(), version: z.number().int().optional(), name: z.string().trim().min(1, "Name the scorecard.").max(150), subject: z.enum(["individual", "team", "department", "project", "client", "company"]), department: z.string().trim().max(200).default(""), memberId: id.nullable().default(null),
  items: z.array(z.object({ kpiId: id, weight: z.number().positive().max(1000) })).min(1, "Add at least one KPI.").max(100), isHealth: z.boolean().default(false),
}).refine((s) => !s.isHealth || s.subject === "company", "Company health needs a company scorecard.");
type Card = { id: string; version: number; name: string; subject: string; department: string | null; member_id: string | null; items: Array<{ kpiId: string; weight: number }>; is_health: boolean };

export function saveScorecard(db: Database, actor: Actor, input: z.infer<typeof scorecardSchema>) {
  return withTenant(db, actor, async (tx) => {
    const target = { owner_id: null, department: await officialDepartment(tx, actor, input.department) };
    if (!inScope(actor, writes(actor), target)) throw new AppError(403, "You can only manage scorecards for your own department.", "forbidden");
    if (input.isHealth && writes(actor) !== "all") throw new AppError(403, "Only someone who manages all performance data can set company health.", "forbidden");
    const seen = new Set((await visibleKpis(tx, actor)).map((k) => k.id));
    const [before] = input.id ? await tx.query<Card>("select * from scorecard where id = $1", [input.id]) : [];
    if (input.items.some((i) => !seen.has(i.kpiId) && !before?.items.some((x) => x.kpiId === i.kpiId))) throw new AppError(404, "KPI not found.", "not_found");
    if (input.isHealth) await tx.query("update scorecard set is_health = false where is_health and id is distinct from $1", [input.id ?? null]);
    const values = [input.name, input.subject, target.department, input.subject === "individual" ? input.memberId : null, JSON.stringify(input.items), input.isHealth];
    if (input.id) {
      const [old] = await tx.query<Card>("select * from scorecard where id = $1", [input.id]);
      if (!old || !inScope(actor, writes(actor), { owner_id: null, department: old.department })) throw new AppError(404, "Scorecard not found.", "not_found");
      if (input.version !== undefined && old.version !== input.version) throw new AppError(409, "Someone else changed this scorecard. Reload to see the latest version.", "conflict");
      await tx.query("update scorecard set version = version + 1, name = $2, subject = $3, department = $4, member_id = $5, items = $6::jsonb, is_health = $7 where id = $1", [input.id, ...values]);
      return { id: input.id };
    }
    const [row] = await tx.query<{ id: string }>("insert into scorecard(tenant_id, created_by, name, subject, department, member_id, items, is_health) values ($1, $2, $3, $4, $5, $6, $7::jsonb, $8) returning id", [actor.tenantId, actor.membershipId, ...values]);
    return { id: row.id };
  });
}
export function deleteScorecard(db: Database, actor: Actor, cardId: string) {
  return withTenant(db, actor, async (tx) => {
    const [old] = await tx.query<Card>("select * from scorecard where id = $1", [cardId]);
    if (!old || !inScope(actor, writes(actor), { owner_id: null, department: old.department })) throw new AppError(404, "Scorecard not found.", "not_found");
    await tx.query("delete from scorecard where id = $1", [cardId]);
    return {};
  });
}

/** Weighted average of target achievement over the KPIs that have current figures. Always reports what is missing. */
export function score(items: Card["items"], now: Map<string, Measured>) {
  const rated = items.filter((i) => now.get(i.kpiId)?.achievement != null);
  const all = items.reduce((s, i) => s + i.weight, 0), weight = rated.reduce((s, i) => s + i.weight, 0);
  return { score: weight ? Math.round((rated.reduce((s, i) => s + i.weight * now.get(i.kpiId)!.achievement!, 0) / weight) * 10) / 10 : null, coverage: all ? Math.round((weight / all) * 100) : 0, missing: items.filter((i) => !rated.includes(i)).map((i) => i.kpiId) };
}
export function listScorecards(db: Database, actor: Actor) {
  return withTenant(db, actor, async (tx) => {
    const cards = (await tx.query<Card & { member: string | null }>("select s.*, m.display_name as member from scorecard s left join membership m on m.id = s.member_id order by s.is_health desc, s.name")).filter((c) => c.member_id === actor.membershipId || inScope(actor, reads(actor), { owner_id: null, department: c.department }));
    const kpis = await tx.query<Kpi>("select * from kpi where id = any($1::text[])", [[...new Set(cards.flatMap((c) => c.items.map((i) => i.kpiId)))]]), now = await measured(tx, kpis);
    const by = new Map(kpis.map((k) => [k.id, k]));
    return cards.map((c) => {
      const live = c.items.filter((i) => by.get(i.kpiId)?.active);
      return { id: c.id, version: c.version, name: c.name, subject: c.subject, department: c.department, memberId: c.member_id, member: c.member, isHealth: c.is_health, ...score(live, now), items: live.map((i) => ({ ...i, name: by.get(i.kpiId)!.name, unit: by.get(i.kpiId)!.unit, target: by.get(i.kpiId)!.target, ...now.get(i.kpiId)! })), can: inScope(actor, writes(actor), { owner_id: null, department: c.department }) };
    });
  });
}

/** Refreshes KPIs that follow a tracker, and asks for figures that are overdue. */
export async function runKpis(tx: Tx, tenantId: string, timezone: string, now: Date, awake: boolean): Promise<number> {
  const day = dateIn(timezone, now);
  const kpis = await tx.query<Kpi>("select * from kpi where active");
  let sent = 0;
  for (const k of kpis) {
    if (k.tracker_id && k.tracker_measure) {
      const m = await measureTracker(tx, k.tracker_id, k.tracker_measure);
      // No figure is stored when there is nothing to measure, so it shows as missing instead of zero.
      if (m?.value != null) await storeReading(tx, tenantId, k, periodOf(day, k.frequency), m.value, "tracker", null, m.missing ? `${m.missing} ${m.missing === 1 ? "row" : "rows"} had no value and ${m.missing === 1 ? "was" : "were"} left out.` : "");
      continue;
    }
    if (!awake || !k.owner_id) continue;
    const period = lastFullPeriod(day, k.frequency), start = periodOf(day, k.frequency);
    // Two days' grace, except for daily figures.
    if (k.frequency !== "daily" && day < addDays(start, 2)) continue;
    if ((await tx.query("select 1 from kpi_reading where kpi_id = $1 and period >= $2 limit 1", [k.id, period])).length) continue;
    if (await notify(tx, tenantId, { to: k.owner_id, kind: "kpi_missing", category: "system", title: `Figure needed: ${k.name}`, body: `Nothing has been entered for the period starting ${period}.`, link: `/kpis?id=${k.id}`, key: `kpi:${k.id}:${period}:missing`, email: k.frequency !== "daily", meta: { action: "Enter the figure." } })) sent++;
  }
  return sent;
}
