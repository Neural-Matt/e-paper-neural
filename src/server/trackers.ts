import { z } from "zod";
import { calculate, checkFields, cleanValue, fieldTypes, Row, summarise, TrackerField } from "@/lib/tracker";
import type { Value } from "@/lib/formula";
import type { Database, Tx } from "./db";
import { scopeFor } from "./permissions";
import { dateIn } from "./policy";
import { Actor, AppError, requireCapability, withTenant } from "./tenancy";

const id = z.string().min(1).max(100);
const key = z.string().regex(/^[a-z][a-z0-9_]{0,40}$/);
export const fieldSchema = z.object({
  key, label: z.string().trim().min(1, "Name every column.").max(100), type: z.enum(fieldTypes), required: z.boolean().optional(), options: z.array(z.string().trim().min(1).max(100)).max(200).optional(),
  min: z.number().optional(), max: z.number().optional(), formula: z.string().max(1000).optional(), linkTo: id.optional(),
});
const filter = z.object({ field: key, op: z.enum(["is", "is_not", "above", "below", "blank", "not_blank"]), value: z.string().max(200).optional() });
export const measureSchema = z.object({ measure: z.enum(["count", "sum", "average", "min", "max"]), field: key.optional(), filters: z.array(filter).max(10).optional() }).refine((m) => m.measure === "count" || m.field, "Choose a column to measure.");
const widget = z.object({ id: z.string().max(60), title: z.string().trim().min(1).max(100), type: z.enum(["number", "bar", "line", "pie"]), measure: z.enum(["count", "sum", "average", "min", "max"]), field: key.optional(), groupBy: key.optional(), filters: z.array(filter).max(10).optional() });
const rule = filter.extend({ colour: z.enum(["good", "warn", "critical"]) });
export const trackerSchema = z.object({
  name: z.string().trim().min(1, "Name the tracker.").max(120), description: z.string().trim().max(1000).default(""), fields: z.array(fieldSchema).min(1, "Add at least one column.").max(100),
  widgets: z.array(widget).max(30).default([]), rules: z.array(rule).max(30).default([]), keyField: key.nullable().default(null),
  audience: z.enum(["private", "unit", "everyone"]).default("private"), unitId: id.nullable().default(null), audienceEdits: z.boolean().default(false),
  people: z.array(z.object({ id, level: z.enum(["view", "edit", "manage"]) })).max(500).default([]),
}).refine((t) => t.audience !== "unit" || t.unitId, "Choose which department can see it.");
type Definition = z.infer<typeof trackerSchema>;

export type Level = "view" | "edit" | "manage";
const rank = { none: 0, view: 1, edit: 2, manage: 3 };
interface Tracker { id: string; name: string; description: string; fields: TrackerField[]; widgets: Definition["widgets"]; rules: Definition["rules"]; key_field: string | null; audience: string; unit_id: string | null; audience_edits: boolean; version: number; archived_at: string | null; level: Level | "none"; created_by: string }

/** Access is decided per tracker: its creator, named people, a department, or everyone inside the organisation. */
const levelSql = `case when t.created_by = $1 then 'manage' else coalesce((select a.level from tracker_access a where a.tracker_id = t.id and a.membership_id = $1),
  case when (t.audience = 'everyone' and $2) or (t.audience = 'unit' and ($3 or exists (select 1 from org_unit o where o.id = t.unit_id and o.name = any($4::text[])))) then case when t.audience_edits and $5 then 'edit' else 'view' end else 'none' end) end`;
const levelArgs = (actor: Actor) => [actor.membershipId, scopeFor(actor.permissions, "users", "read") === "all", scopeFor(actor.permissions, "kpis", "read") === "all", actor.departments, scopeFor(actor.permissions, "actions", "write") !== "none"];

export async function openTracker(tx: Tx, actor: Actor, trackerId: string, need: Level): Promise<Tracker> {
  const [t] = await tx.query<Tracker>(`select t.*, ${levelSql} as level from tracker t where t.id = $6`, [...levelArgs(actor), trackerId]);
  if (!t || t.level === "none") throw new AppError(404, "Tracker not found.", "not_found");
  if (rank[t.level] < rank[need]) throw new AppError(403, need === "manage" ? "Only someone who manages this tracker can do that." : "You can view this tracker but not change it.", "forbidden");
  if (need !== "view" && t.archived_at && need !== "manage") throw new AppError(409, "This tracker is archived.", "archived");
  return t;
}
export async function today(tx: Tx) {
  const [t] = await tx.query<{ timezone: string }>("select timezone from tenant");
  return dateIn(t.timezone, new Date());
}

export function listTrackers(db: Database, actor: Actor) {
  return withTenant(db, actor, (tx) => tx.query(
    `select * from (select t.id, t.name, t.description, t.audience, u.name as unit, t.archived_at as "archivedAt", t.updated_at as "updatedAt", jsonb_array_length(t.fields) as columns, ${levelSql} as level,
       (select count(*)::int from tracker_row r where r.tracker_id = t.id and r.deleted_at is null) as rows, (select max(r.updated_at) from tracker_row r where r.tracker_id = t.id) as "lastChange"
     from tracker t left join org_unit u on u.id = t.unit_id) x where level <> 'none' order by name`, levelArgs(actor)));
}

async function check(tx: Tx, actor: Actor, input: Definition) {
  const problem = checkFields(input.fields);
  if (problem) throw new AppError(400, problem, "invalid");
  const keys = new Set(input.fields.map((f) => f.key));
  const used = [input.keyField, ...input.widgets.flatMap((w) => [w.field, w.groupBy, ...(w.filters ?? []).map((f) => f.field)]), ...input.rules.map((r) => r.field)].filter((k): k is string => Boolean(k));
  if (used.some((k) => !keys.has(k))) throw new AppError(400, "A chart, rule or key uses a column that no longer exists.", "invalid");
  if (input.keyField && input.fields.find((f) => f.key === input.keyField)?.type === "formula") throw new AppError(400, "A calculated column cannot identify rows.", "invalid");
  for (const f of input.fields) if (f.linkTo) await openTracker(tx, actor, f.linkTo, "view");
  if (input.unitId && !(await tx.query("select 1 from org_unit where id = $1", [input.unitId])).length) throw new AppError(400, "Unknown department.");
  const people = [...new Set(input.people.map((p) => p.id))];
  if (people.length && (await tx.query("select 1 from membership where id = any($1::text[]) and status = 'active'", [people])).length !== people.length) throw new AppError(400, "Choose active members only.");
}
async function setPeople(tx: Tx, actor: Actor, trackerId: string, people: Definition["people"]) {
  await tx.query("delete from tracker_access where tracker_id = $1", [trackerId]);
  for (const p of people) await tx.query("insert into tracker_access(tenant_id, tracker_id, membership_id, level) values ($1, $2, $3, $4) on conflict do nothing", [actor.tenantId, trackerId, p.id, p.level]);
}

export type RowInput = { id?: string; version?: number; data: Record<string, unknown> };
export interface RowProblem { row: number; errors: string[] }
const MAX_ROWS = 20_000;

/** All or nothing: every problem is reported by row, and nothing is saved until all rows are valid. */
export async function writeRows(tx: Tx, actor: Actor, t: Pick<Tracker, "id" | "fields" | "key_field">, rows: RowInput[], show = 200) {
  const inputs = t.fields.filter((f) => f.type !== "formula"), problems: RowProblem[] = [];
  const keyOf = (data: Row) => (t.key_field && data[t.key_field] !== null && data[t.key_field] !== undefined ? String(data[t.key_field]).trim().toLowerCase() : null);
  const existing = await tx.query<{ id: string; data: Row; version: number }>("select id, data, version from tracker_row where tracker_id = $1 and deleted_at is null for update", [t.id]);
  const byId = new Map(existing.map((r) => [r.id, r])), byKey = new Map<string, string>();
  for (const r of existing) { const k = keyOf(r.data); if (k) byKey.set(k, r.id); }
  const seen = new Set<string>();
  const ready = rows.map((row, i) => {
    const errors: string[] = [];
    let target = row.id ? byId.get(row.id) : undefined;
    const keyField = t.key_field && t.key_field in row.data ? inputs.find((f) => f.key === t.key_field) : undefined;
    const matched = keyField && !row.id ? byKey.get(String(cleanValue(keyField, row.data[keyField.key]).value ?? "").trim().toLowerCase()) : undefined;
    // An existing row already has its other columns, so only a new row needs all of them.
    const typed = Object.fromEntries(inputs.filter((f) => f.key in row.data || !(row.id || matched)).map((f) => { const { value, error } = cleanValue(f, row.data[f.key]); if (error) errors.push(error); return [f.key, value]; }));
    if (row.id && !target) errors.push("This row no longer exists.");
    const data = { ...target?.data, ...typed } as Row, k = keyOf(data);
    if (k) {
      if (seen.has(k)) errors.push(`"${k}" appears more than once.`);
      seen.add(k);
      const other = byKey.get(k);
      if (other && other !== target?.id) {
        if (row.id) errors.push(`Another row already uses "${k}".`);
        else { target = byId.get(other); Object.assign(data, target!.data, typed); }
      }
    }
    if (target && row.version !== undefined && target.version !== row.version) throw new AppError(409, "Someone else changed this row. Reload to see the latest version.", "conflict");
    if (errors.length) problems.push({ row: i + 1, errors });
    return { target: target?.id, data };
  });
  if (problems.length) return { problems: problems.slice(0, show), created: 0, updated: 0 };
  const fresh = ready.filter((r) => !r.target), changed = ready.filter((r) => r.target);
  if (existing.length + fresh.length > MAX_ROWS) throw new AppError(400, `A tracker can hold up to ${MAX_ROWS.toLocaleString("en-GB")} rows.`);
  if (fresh.length) await tx.query("insert into tracker_row(tenant_id, tracker_id, data, created_by, updated_by) select $1, $2, v, $4, $4 from jsonb_array_elements($3::jsonb) with ordinality as x(v, n) order by n", [actor.tenantId, t.id, JSON.stringify(fresh.map((r) => r.data)), actor.membershipId]);
  if (changed.length) await tx.query("update tracker_row r set data = x.v->'data', version = version + 1, updated_by = $3, updated_at = now() from jsonb_array_elements($2::jsonb) as x(v) where r.tracker_id = $1 and r.id = x.v->>'target'", [t.id, JSON.stringify(changed), actor.membershipId]);
  return { problems: [], created: fresh.length, updated: changed.length };
}

export async function createTracker(db: Database, actor: Actor, input: Definition, rows: Record<string, unknown>[] = []) {
  if (scopeFor(actor.permissions, "actions", "write") === "none" || scopeFor(actor.permissions, "users", "read") !== "all") throw new AppError(403, "You do not have permission to create trackers.", "forbidden");
  if (rows.length) requireCapability(actor, "data.import");
  return withTenant(db, actor, async (tx) => {
    await check(tx, actor, input);
    const [t] = await tx.query<{ id: string }>("insert into tracker(tenant_id, name, description, fields, widgets, rules, key_field, audience, unit_id, audience_edits, created_by) values ($1, $2, $3, $4::jsonb, $5::jsonb, $6::jsonb, $7, $8, $9, $10, $11) returning id",
      [actor.tenantId, input.name, input.description, JSON.stringify(input.fields), JSON.stringify(input.widgets), JSON.stringify(input.rules), input.keyField, input.audience, input.audience === "unit" ? input.unitId : null, input.audienceEdits, actor.membershipId]);
    await setPeople(tx, actor, t.id, input.people);
    const result = rows.length ? await writeRows(tx, actor, { id: t.id, fields: input.fields, key_field: input.keyField }, rows.map((data) => ({ data }))) : { problems: [], created: 0, updated: 0 };
    // Leaves no half-made tracker behind when the file has problems.
    if (result.problems.length) throw new RowsError(result.problems);
    return { id: t.id, created: result.created };
  });
}
export class RowsError extends AppError {
  constructor(public problems: RowProblem[]) { super(400, `${problems.length === 200 ? "At least 200" : problems.length} ${problems.length === 1 ? "row has" : "rows have"} problems. Nothing was saved.`, "row_errors"); }
}

export function updateTracker(db: Database, actor: Actor, trackerId: string, input: Definition, version: number) {
  return withTenant(db, actor, async (tx) => {
    const t = await openTracker(tx, actor, trackerId, "manage");
    if (t.version !== version) throw new AppError(409, "Someone else changed this tracker. Reload to see the latest version.", "conflict");
    await check(tx, actor, input);
    // Existing values must still fit; a column is never silently emptied by changing its type.
    const before = new Map(t.fields.map((f) => [f.key, f]));
    const changed = input.fields.filter((f) => f.type !== "formula" && before.has(f.key) && before.get(f.key)!.type !== "formula" && JSON.stringify({ ...before.get(f.key), label: "" }) !== JSON.stringify({ ...f, label: "" }));
    if (changed.length) {
      const rows = await tx.query<{ id: string; data: Row }>("select id, data from tracker_row where tracker_id = $1 and deleted_at is null order by position", [t.id]);
      const problems = rows.map((r, i) => ({ row: i + 1, errors: changed.map((f) => cleanValue({ ...f, required: false }, r.data[f.key]).error).filter((e): e is string => Boolean(e)) })).filter((p) => p.errors.length);
      if (problems.length) throw new RowsError(problems.slice(0, 200));
      const next = rows.map((r) => ({ id: r.id, data: { ...r.data, ...Object.fromEntries(changed.map((f) => [f.key, cleanValue({ ...f, required: false }, r.data[f.key]).value])) } }));
      await tx.query("update tracker_row r set data = x.v->'data' from jsonb_array_elements($2::jsonb) as x(v) where r.tracker_id = $1 and r.id = x.v->>'id' and r.data <> x.v->'data'", [t.id, JSON.stringify(next)]);
    }
    await tx.query("update tracker set name = $2, description = $3, fields = $4::jsonb, widgets = $5::jsonb, rules = $6::jsonb, key_field = $7, audience = $8, unit_id = $9, audience_edits = $10, version = version + 1, updated_at = now() where id = $1",
      [t.id, input.name, input.description, JSON.stringify(input.fields), JSON.stringify(input.widgets), JSON.stringify(input.rules), input.keyField, input.audience, input.audience === "unit" ? input.unitId : null, input.audienceEdits]);
    await setPeople(tx, actor, t.id, input.people);
    return {};
  });
}
export function archiveTracker(db: Database, actor: Actor, trackerId: string, archived: boolean) {
  return withTenant(db, actor, async (tx) => {
    await openTracker(tx, actor, trackerId, "manage");
    await tx.query(`update tracker set archived_at = ${archived ? "now()" : "null"}, version = version + 1 where id = $1`, [trackerId]);
    return {};
  });
}

export function readTracker(db: Database, actor: Actor, trackerId: string) {
  return withTenant(db, actor, async (tx) => {
    const t = await openTracker(tx, actor, trackerId, "view");
    const rows = await tx.query<{ id: string; data: Row; version: number; updatedAt: string; updatedBy: string | null }>(`select r.id, r.data, r.version, r.updated_at as "updatedAt", m.display_name as "updatedBy" from tracker_row r left join membership m on m.id = r.updated_by where r.tracker_id = $1 and r.deleted_at is null order by r.position`, [t.id]);
    const data = calculate(t.fields, rows.map((r) => r.data), await today(tx));
    const people = t.level === "manage" ? await tx.query("select membership_id as id, level from tracker_access where tracker_id = $1", [t.id]) : [];
    // Labels for linked rows, only from trackers this person may open.
    const links: Record<string, Array<{ id: string; label: string }>> = {};
    for (const f of t.fields) if (f.linkTo) {
      const other = await openTracker(tx, actor, f.linkTo, "view").catch((e) => { if (e instanceof AppError) return null; throw e; });
      const first = other?.fields.find((x) => x.type !== "formula");
      links[f.key] = other && first ? await tx.query("select id, coalesce(data->>$2, id) as label from tracker_row where tracker_id = $1 and deleted_at is null order by position limit 5000", [other.id, first.key]) : [];
    }
    return {
      tracker: { id: t.id, name: t.name, description: t.description, fields: t.fields, widgets: t.widgets, rules: t.rules, keyField: t.key_field, audience: t.audience, unitId: t.unit_id, audienceEdits: t.audience_edits, version: t.version, archived: Boolean(t.archived_at), level: t.level, people },
      rows: rows.map((r, i) => ({ ...r, data: data[i] })), links,
    };
  });
}

export function saveRows(db: Database, actor: Actor, trackerId: string, rows: RowInput[]) {
  return withTenant(db, actor, async (tx) => {
    const result = await writeRows(tx, actor, await openTracker(tx, actor, trackerId, "edit"), rows);
    if (result.problems.length) throw new RowsError(result.problems);
    return result;
  });
}
export function deleteRows(db: Database, actor: Actor, trackerId: string, ids: string[], restore = false) {
  return withTenant(db, actor, async (tx) => {
    await openTracker(tx, actor, trackerId, "edit");
    const rows = await tx.query(`update tracker_row set deleted_at = ${restore ? "null" : "now()"}, version = version + 1, updated_by = $3, updated_at = now() where tracker_id = $1 and id = any($2::text[]) and deleted_at is ${restore ? "not null" : "null"} returning id`, [trackerId, ids, actor.membershipId]);
    return { changed: rows.length };
  });
}
/** Field-by-field history of one row, for anyone who can open the tracker. */
export function rowHistory(db: Database, actor: Actor, trackerId: string, rowId: string) {
  return withTenant(db, actor, async (tx) => {
    const t = await openTracker(tx, actor, trackerId, "view");
    const log = await tx.query<{ at: string; actor: string | null; action: string; before: { data: Row; deleted_at: string | null } | null; after: { data: Row; deleted_at: string | null } | null }>(
      `select a.at, m.display_name as actor, a.action, a.before, a.after from audit_log a left join membership m on m.id = a.actor_id where a.entity = 'tracker_row' and a.entity_id = $1 and coalesce(a.after, a.before)->>'tracker_id' = $2 order by a.id desc limit 200`, [rowId, trackerId]);
    return log.map((l) => ({
      at: l.at, actor: l.actor, action: l.action === "insert" ? "added" : !l.before?.deleted_at && l.after?.deleted_at ? "deleted" : l.before?.deleted_at && !l.after?.deleted_at ? "restored" : "changed",
      changes: t.fields.filter((f) => f.type !== "formula" && l.before && JSON.stringify(l.before.data[f.key] ?? null) !== JSON.stringify(l.after?.data[f.key] ?? null)).map((f) => ({ field: f.label, from: l.before!.data[f.key] ?? null, to: l.after?.data[f.key] ?? null })),
    }));
  });
}

/** One figure from a tracker, for KPIs that follow live data. */
export async function measureTracker(tx: Tx, trackerId: string, m: z.infer<typeof measureSchema>): Promise<{ value: number | null; used: number; missing: number } | null> {
  const [t] = await tx.query<{ fields: TrackerField[] }>("select fields from tracker where id = $1", [trackerId]);
  if (!t || (m.field && !t.fields.some((f) => f.key === m.field))) return null;
  const rows = await tx.query<{ data: Record<string, Value> }>("select data from tracker_row where tracker_id = $1 and deleted_at is null", [trackerId]);
  const [r] = summarise(calculate(t.fields, rows.map((x) => x.data), await today(tx)), m);
  return r ? { value: rows.length ? r.value : null, used: r.used, missing: r.missing } : null;
}
