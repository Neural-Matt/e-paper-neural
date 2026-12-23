import { z } from "zod";
import type { Database, Tx } from "./db";
import { measured, visibleKpis } from "./kpis";
import { logEvent, notify } from "./notify";
import { scopeFor } from "./permissions";
import { isDay } from "./policy";
import { inScope, officialDepartment } from "./records";
import { Actor, AppError, withTenant } from "./tenancy";

const id = z.string().min(1).max(100), ids = z.array(id).max(100).default([]);
const day = z.string().refine(isDay, "Choose a valid date.").nullable().default(null), number = z.number().finite().nullable().default(null), words = z.string().trim().max(4000).default("");
export const strategyKinds = ["vision", "mission", "objective", "key_result", "goal", "plan", "initiative", "milestone", "risk", "benefit"] as const;
export const strategySchema = z.object({
  id: id.optional(), version: z.number().int().optional(), parentId: id.nullable().default(null), kind: z.enum(strategyKinds), title: z.string().trim().min(1, "Give it a title.").max(300), description: words, perspective: z.enum(["financial", "customer", "internal", "learning"]).nullable().default(null),
  ownerId: id.nullable().default(null), department: z.string().trim().max(200).default(""), startsOn: day, endsOn: day, status: z.enum(["planned", "on_track", "at_risk", "off_track", "achieved", "stopped"]).default("planned"), reviewOn: day,
  facts: z.object({ budget: number, spent: number, currency: z.string().regex(/^[A-Z]{3}$/).or(z.literal("")).default(""), unit: z.string().max(20).default(""), start: number, target: number, actual: number, likelihood: z.number().int().min(1).max(5).nullable().default(null), impact: z.number().int().min(1).max(5).nullable().default(null), mitigation: words, expected: words, evidence: words }).partial().default({}),
  kpiIds: ids, projectIds: ids, commitmentIds: ids, dependsOn: ids,
}).refine((s) => !s.startsOn || !s.endsOn || s.endsOn >= s.startsOn, "The end date is before the start date.").refine((s) => s.status !== "achieved" || !["benefit", "initiative"].includes(s.kind) || Boolean(s.facts.evidence), "Give the evidence that the intended result was achieved.");
interface Item { id: string; parent_id: string | null; kind: string; title: string; owner_id: string | null; department: string | null; status: string; facts: Record<string, unknown>; kpi_ids: string[]; project_ids: string[]; commitment_ids: string[]; depends_on: string[]; review_on: string | null; version: number }

const scope = (actor: Actor, mode: "read" | "write") => scopeFor(actor.permissions, "kpis", mode);
const insider = (actor: Actor) => scopeFor(actor.permissions, "users", "read") === "all";
/** Vision, mission and objectives are for all staff. The detail below them follows performance access. */
const canSee = (actor: Actor, s: Item) => (insider(actor) && ["vision", "mission", "objective"].includes(s.kind)) || s.owner_id === actor.membershipId || inScope(actor, scope(actor, "read"), s);

export function saveStrategy(db: Database, actor: Actor, input: z.infer<typeof strategySchema>) {
  return withTenant(db, actor, async (tx) => {
    const next = { owner_id: input.ownerId, department: await officialDepartment(tx, actor, input.department) };
    const [old] = input.id ? await tx.query<Item>("select * from strategy_item where id = $1 for update", [input.id]) : [];
    if (input.id && (!old || !canSee(actor, old))) throw new AppError(404, "Item not found.", "not_found");
    if (!inScope(actor, scope(actor, "write"), next) || (old && !inScope(actor, scope(actor, "write"), old))) throw new AppError(403, "You can only change strategy items for your own department.", "forbidden");
    if (["vision", "mission"].includes(input.kind) && scope(actor, "write") !== "all") throw new AppError(403, "Only senior management can set the vision and mission.", "forbidden");
    if (old && old.version !== input.version) throw new AppError(409, "Someone else changed this. Reload to see the latest version.", "conflict");
    if (input.ownerId && !(await tx.query("select 1 from membership where id = $1 and status = 'active'", [input.ownerId])).length) throw new AppError(400, "Choose active members only.");
    const all = await tx.query<Item>("select * from strategy_item where archived_at is null"), by = new Map(all.map((s) => [s.id, s]));
    // Links this person cannot see are not in their form, so they are kept instead of being dropped.
    const unseen = (v: string | null) => v !== null && by.has(v) && !canSee(actor, by.get(v)!);
    if (old && !input.parentId && unseen(old.parent_id)) input.parentId = old.parent_id;
    const hidden = old ? old.depends_on.filter((v) => unseen(v) && !input.dependsOn.includes(v)) : [];
    for (const link of [input.parentId === old?.parent_id ? null : input.parentId, ...input.dependsOn]) if (link && (!by.has(link) || !canSee(actor, by.get(link)!))) throw new AppError(404, "Item not found.", "not_found");
    for (let up = input.parentId, n = 0; up && n < 50; up = by.get(up)?.parent_id ?? null, n++) if (up === input.id) throw new AppError(400, "An item cannot sit below itself.");
    if (input.id && input.dependsOn.includes(input.id)) throw new AppError(400, "An item cannot depend on itself.");
    const seen = new Set((await visibleKpis(tx, actor)).map((k) => k.id)), kept = (list: string[], before: string[] | undefined, ok: (v: string) => boolean) => { if (list.some((v) => !ok(v) && !before?.includes(v))) throw new AppError(404, "A linked item was not found.", "not_found"); return [...new Set(list)]; };
    const work = await visibleWork(tx, actor, [...input.projectIds, ...input.commitmentIds]);
    const kpis = kept(input.kpiIds, old?.kpi_ids, (v) => seen.has(v)), projects = kept(input.projectIds, old?.project_ids, (v) => work.has(`projects:${v}`)), commitments = kept(input.commitmentIds, old?.commitment_ids, (v) => work.has(`actions:${v}`));
    const values = [input.parentId, input.kind, input.title, input.description, input.perspective, input.ownerId, next.department, input.startsOn, input.endsOn, input.status, JSON.stringify(input.facts), kpis, projects, commitments, [...input.dependsOn, ...hidden], input.reviewOn];
    if (old) {
      await tx.query("update strategy_item set parent_id = $2, kind = $3, title = $4, description = $5, perspective = $6, owner_id = $7, department = $8, starts_on = $9, ends_on = $10, status = $11, facts = $12::jsonb, kpi_ids = $13::text[], project_ids = $14::text[], commitment_ids = $15::text[], depends_on = $16::text[], review_on = $17, version = version + 1 where id = $1", [old.id, ...values]);
      return { id: old.id };
    }
    const [row] = await tx.query<{ id: string }>("insert into strategy_item(tenant_id, parent_id, kind, title, description, perspective, owner_id, department, starts_on, ends_on, status, facts, kpi_ids, project_ids, commitment_ids, depends_on, review_on) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13::text[], $14::text[], $15::text[], $16::text[], $17) returning id", [actor.tenantId, ...values]);
    return { id: row.id };
  });
}

async function visibleWork(tx: Tx, actor: Actor, wanted: string[]) {
  const rows = await tx.query<{ collection: "projects" | "actions"; id: string; title: string; progress: number | null; status: string | null; owner_id: string | null; department: string | null; participants: string[] }>(
    `select r.collection, r.id, coalesce(r.data->>'name', r.data->>'title') as title, (r.data->>'progress')::float8 as progress, coalesce(c.state, r.data->>'status') as status, r.owner_id, r.department, r.participants from record r left join commitment c on r.collection = 'actions' and c.record_id = r.id where r.collection in ('projects', 'actions') and r.id = any($1::text[]) and r.deleted_at is null`, [wanted]);
  return new Map(rows.filter((r) => inScope(actor, scopeFor(actor.permissions, r.collection, "read"), r, true)).map((r) => [`${r.collection}:${r.id}`, { id: r.id, title: r.title, progress: r.progress, status: r.status }]));
}

export function listStrategy(db: Database, actor: Actor) {
  return withTenant(db, actor, async (tx) => {
    const items = (await tx.query<Item & { owner: string | null }>("select s.*, m.display_name as owner from strategy_item s left join membership m on m.id = s.owner_id where s.archived_at is null order by s.created_at")).filter((s) => canSee(actor, s));
    const kpis = await visibleKpis(tx, actor), now = await measured(tx, kpis), work = await visibleWork(tx, actor, items.flatMap((s) => [...s.project_ids, ...s.commitment_ids]));
    const seen = new Set(items.map((s) => s.id));
    const reviews = await tx.query<{ record_id: string }>("select e.record_id, m.display_name as by, e.detail, e.at from record_event e left join membership m on m.id = e.actor_id where e.collection = 'strategy_item' and e.record_id = any($1::text[]) order by e.id desc", [[...seen]]);
    return items.map((s) => {
      const linked = kpis.filter((k) => s.kpi_ids.includes(k.id)).map((k) => ({ ...now.get(k.id)!, name: k.name, unit: k.unit, target: k.target }));
      const jobs = [...s.project_ids.map((v) => work.get(`projects:${v}`)), ...s.commitment_ids.map((v) => work.get(`actions:${v}`))].filter((v) => v !== undefined);
      const f = s.facts as { start?: number | null; target?: number | null; actual?: number | null };
      const measuredProgress = f.target != null && f.actual != null && f.target !== (f.start ?? 0) ? Math.round(Math.max(0, Math.min(1, (f.actual - (f.start ?? 0)) / (f.target - (f.start ?? 0)))) * 100) : null;
      const rated = linked.filter((k) => k.achievement !== null), known = jobs.filter((j) => j.progress !== null);
      return {
        ...s, tenant_id: undefined, parent_id: s.parent_id && seen.has(s.parent_id) ? s.parent_id : null, depends_on: s.depends_on.filter((d) => seen.has(d)), kpis: linked, work: jobs, hiddenLinks: s.kpi_ids.length + s.project_ids.length + s.commitment_ids.length - linked.length - jobs.length,
        // Results and activity are separate on purpose: finishing tasks does not prove the outcome arrived.
        results: measuredProgress ?? (rated.length ? Math.round(rated.reduce((n, k) => n + k.achievement!, 0) / rated.length) : null), resultsMissing: linked.length - rated.length,
        activity: known.length ? Math.round(known.reduce((n, j) => n + j.progress!, 0) / known.length) : null, activityMissing: jobs.length - known.length,
        reviews: reviews.filter((r) => r.record_id === s.id), can: { edit: inScope(actor, scope(actor, "write"), s) },
      };
    });
  });
}
export const reviewSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("review"), id, status: strategySchema.shape.status.unwrap(), note: z.string().trim().min(3, "Say what the review found.").max(4000), nextReview: day }),
  z.object({ action: z.literal("archive"), id }),
]);
export function reviewStrategy(db: Database, actor: Actor, input: z.infer<typeof reviewSchema>) {
  return withTenant(db, actor, async (tx) => {
    const [s] = await tx.query<Item>("select * from strategy_item where id = $1 and archived_at is null for update", [input.id]);
    if (!s || !canSee(actor, s)) throw new AppError(404, "Item not found.", "not_found");
    if (!inScope(actor, scope(actor, "write"), s) && !(input.action === "review" && s.owner_id === actor.membershipId)) throw new AppError(403, "You cannot change this item.", "forbidden");
    if (input.action === "archive") {
      if ((await tx.query("select 1 from strategy_item where parent_id = $1 and archived_at is null", [s.id])).length) throw new AppError(409, "Move or archive what sits below it first.", "in_use");
      await tx.query("update strategy_item set archived_at = now(), version = version + 1 where id = $1", [s.id]);
      return {};
    }
    if (input.status === "achieved" && ["benefit", "initiative"].includes(s.kind) && !s.facts.evidence) throw new AppError(400, "Give the evidence that the intended result was achieved.");
    await tx.query("update strategy_item set status = $2, review_on = $3, version = version + 1 where id = $1", [s.id, input.status, input.nextReview]);
    await logEvent(tx, actor.tenantId, actor.membershipId, "strategy_item", s.id, "review", { from: s.status, to: input.status, note: input.note });
    return {};
  });
}
export async function runStrategy(tx: Tx, tenantId: string, today: string): Promise<number> {
  let sent = 0;
  for (const s of await tx.query<Item>("select * from strategy_item where archived_at is null and owner_id is not null and review_on <= $1 and status not in ('achieved', 'stopped')", [today])) if (await notify(tx, tenantId, { to: s.owner_id!, kind: "strategy_review", category: "tasks", title: `Review due: ${s.title}`, link: `/strategy?id=${s.id}`, key: `strategy:${s.id}:${s.review_on}`, meta: { due: s.review_on!, action: "Record what the review found." } })) sent++;
  return sent;
}
