import { z } from "zod";
import type { Database, Tx } from "./db";
import { canSeeFlag } from "./flags";
import { Kpi, measured, visibleKpis } from "./kpis";
import { notify } from "./notify";
import { scopeFor } from "./permissions";
import { addDays, isDay } from "./policy";
import { inScope, officialDepartment } from "./records";
import { Actor, AppError, withTenant } from "./tenancy";
import { today } from "./trackers";

const id = z.string().min(1).max(100);
const day = z.string().refine(isDay, "Choose a valid date.");
const long = z.string().trim().max(8000).default("");
const money = z.number().min(0).max(1e15).nullable();
export const contractSchema = z.object({
  id: id.optional(), version: z.number().int().optional(), ref: z.string().trim().min(1, "Enter the contract reference.").max(60), client: z.string().trim().min(1, "Enter the client.").max(200), title: z.string().trim().min(1, "Enter a title.").max(200),
  currency: z.string().regex(/^[A-Z]{3}$/, "Use a three-letter currency code."), value: money.default(null), feeType: z.enum(["fixed", "variable", "mixed"]).default("fixed"),
  startDate: day, endDate: day, noticeDays: z.number().int().min(0).max(1000).default(90), terms: long, penalties: long, resources: long, disputes: long,
  obligations: z.array(z.object({ id, text: z.string().trim().min(1).max(1000), due: day.nullable().default(null), done: z.boolean().default(false) })).max(200).default([]),
  kpiIds: z.array(id).max(50).default([]), ownerId: id.nullable().default(null), department: z.string().trim().max(200).default(""), status: z.enum(["draft", "active", "ended", "terminated"]).default("active"), portalMembers: z.array(id).max(50).default([]),
}).refine((c) => c.endDate >= c.startDate, "The end date is before the start date.");

export interface Contract { id: string; ref: string; client: string; title: string; currency: string; value: number | null; fee_type: string; start_date: string; end_date: string; notice_days: number; terms: string; penalties: string; resources: string; disputes: string; obligations: Array<{ id: string; text: string; due: string | null; done: boolean }>; kpi_ids: string[]; owner_id: string | null; department: string | null; status: string; portal_members: string[]; version: number }
export interface Period { contract_id: string; period: string; entitled: number | null; delivered: number | null; delivery_note: string; delivered_by: string | null; verified_by: string | null; verified_at: string | null; earned: number | null; deductions: number; invoice_ref: string; invoiced: number | null; invoice_due: string | null; paid: number | null; reconciled_at: string | null; note: string }
const contractColumns = "c.id, c.ref, c.client, c.title, c.currency, c.value::float8 as value, c.fee_type, c.start_date, c.end_date, c.notice_days, c.terms, c.penalties, c.resources, c.disputes, c.obligations, c.kpi_ids, c.owner_id, c.department, c.status, c.portal_members, c.version";
const periodColumns = "contract_id, period, entitled::float8 as entitled, delivered, delivery_note, delivered_by, verified_by, verified_at, earned::float8 as earned, deductions::float8 as deductions, invoice_ref, invoiced::float8 as invoiced, invoice_due, paid::float8 as paid, reconciled_at, note";

const inReach = (actor: Actor, mode: "read" | "write", c: { owner_id: string | null; department: string | null }) => inScope(actor, scopeFor(actor.permissions, "opportunities", mode), c);
const finance = (actor: Actor, c: { owner_id: string | null; department: string | null }) => inScope(actor, scopeFor(actor.permissions, "receivables", "write"), c);

async function load(tx: Tx, actor: Actor, contractId: string, write = false) {
  const [c] = await tx.query<Contract>(`select ${contractColumns} from contract c where c.id = $1 for update`, [contractId]);
  if (!c || !inReach(actor, "read", c)) throw new AppError(404, "Contract not found.", "not_found");
  if (write && !inReach(actor, "write", c)) throw new AppError(403, "You can view this contract but not change it.", "forbidden");
  return c;
}

const cents = (n: number) => Math.round(n * 100) / 100;
/** Compares each step of the chain with the one before it. Missing figures are named, never treated as zero. */
export function discrepancies(p: Period, now: string): Array<{ kind: "difference" | "missing"; text: string; amount?: number }> {
  const out: ReturnType<typeof discrepancies> = [];
  const gap = (text: string, amount: number) => { if (Math.abs(amount) >= 0.01) out.push({ kind: "difference", text, amount: cents(Math.abs(amount)) }); };
  const [y, m] = p.period.split("-").map(Number), over = now >= new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
  const due = p.earned === null ? null : p.earned - p.deductions;
  if (p.delivered === null && over) out.push({ kind: "missing", text: "No delivery recorded" });
  if (p.delivered !== null && !p.verified_at) out.push({ kind: "missing", text: "Delivery not verified" });
  if (p.verified_at && p.earned === null) out.push({ kind: "missing", text: "Earned revenue not worked out" });
  if (p.invoiced !== null && !p.verified_at) out.push({ kind: "difference", text: "Invoiced before delivery was verified", amount: p.invoiced });
  if (p.entitled !== null && p.earned !== null) gap(p.earned > p.entitled ? "Earned more than the contract allows" : "Earned less than the contract allows", p.earned - p.entitled);
  if (due !== null && p.invoiced !== null) gap(p.invoiced > due ? "Invoiced more than was earned" : "Invoiced less than was earned", p.invoiced - due);
  if (due !== null && due > 0 && p.invoiced === null && over) out.push({ kind: "missing", text: "Not invoiced" });
  if (p.invoiced !== null) {
    if (p.paid !== null && p.paid > p.invoiced) gap("Paid more than was invoiced", p.paid - p.invoiced);
    else if (p.invoice_due && p.invoice_due < now) gap(p.paid === null ? "Invoice overdue, no payment recorded" : "Invoice overdue, part paid", p.invoiced - (p.paid ?? 0));
  }
  return out;
}

export function listContracts(db: Database, actor: Actor) {
  return withTenant(db, actor, async (tx) => {
    const now = await today(tx);
    const rows = (await tx.query<Contract & { owner: string | null }>(`select ${contractColumns}, m.display_name as owner from contract c left join membership m on m.id = c.owner_id order by c.end_date`)).filter((c) => inReach(actor, "read", c));
    const periods = await tx.query<Period>(`select ${periodColumns} from contract_period where contract_id = any($1::text[]) order by period`, [rows.map((c) => c.id)]);
    const packs = await tx.query<{ contract_id: string }>(`select p.id, p.contract_id, p.title, p.content, p.created_at as "createdAt", p.published_at as "publishedAt", p.withdrawn_at as "withdrawnAt" from contract_pack p where p.contract_id = any($1::text[]) order by p.created_at desc`, [rows.map((c) => c.id)]);
    const kpis = (await visibleKpis(tx, actor)).filter((k) => rows.some((c) => c.kpi_ids.includes(k.id))), figures = await measured(tx, kpis);
    return rows.map((c) => {
      const mine = periods.filter((p) => p.contract_id === c.id).map((p) => ({ ...p, issues: discrepancies(p, now) }));
      const linked = kpis.filter((k) => c.kpi_ids.includes(k.id)).map((k) => ({ name: k.name, unit: k.unit, target: k.target, ...figures.get(k.id)! }));
      const noticeBy = addDays(c.end_date, -c.notice_days), money = mine.filter((p) => p.invoiced !== null);
      // Each reason is a plain fact, so nobody has to trust an unexplained risk score.
      const renewalRisk = c.status !== "active" ? [] : [
        now > c.end_date && "The contract has passed its end date", now <= c.end_date && now >= noticeBy && "The notice period has started", c.disputes && "There is an open dispute",
        linked.some((k) => k.rating === "red") && "A contract KPI is below its limit", linked.some((k) => k.missing) && "A contract KPI has no current figure",
        mine.some((p) => p.issues.some((i) => i.kind === "difference")) && "Money or delivery does not match the contract", c.obligations.some((o) => !o.done && o.due && o.due < now) && "An obligation is overdue",
      ].filter((r): r is string => Boolean(r));
      return { ...c, periods: mine, kpis: linked, packs: packs.filter((p) => p.contract_id === c.id), noticeBy, renewalRisk, outstanding: money.length ? cents(money.reduce((s, p) => s + Math.max(0, p.invoiced! - (p.paid ?? 0)), 0)) : null, can: { edit: inReach(actor, "write", c), finance: finance(actor, c) } };
    });
  });
}

export function saveContract(db: Database, actor: Actor, input: z.infer<typeof contractSchema>) {
  return withTenant(db, actor, async (tx) => {
    const next = { owner_id: input.ownerId, department: await officialDepartment(tx, actor, input.department) };
    if (!inReach(actor, "write", next)) throw new AppError(403, "You can only manage contracts for your own department.", "forbidden");
    const old = input.id ? await load(tx, actor, input.id, true) : null;
    if (old && old.version !== input.version) throw new AppError(409, "Someone else changed this contract. Reload to see the latest version.", "conflict");
    const people = [...new Set([input.ownerId, ...input.portalMembers].filter((v): v is string => Boolean(v)))];
    if (people.length && (await tx.query("select 1 from membership where id = any($1::text[]) and status = 'active'", [people])).length !== people.length) throw new AppError(400, "Choose active members only.");
    // Keeps links the editor cannot see, and lets them add only KPIs they can.
    const seen = new Set((await visibleKpis(tx, actor)).map((k) => k.id));
    if (input.kpiIds.some((k) => !seen.has(k) && !old?.kpi_ids.includes(k))) throw new AppError(404, "KPI not found.", "not_found");
    const kpis = [...new Set([...input.kpiIds, ...(old?.kpi_ids.filter((k) => !seen.has(k)) ?? [])])];
    const values = [input.ref, input.client, input.title, input.currency, input.value, input.feeType, input.startDate, input.endDate, input.noticeDays, input.terms, input.penalties, input.resources, input.disputes, JSON.stringify(input.obligations), kpis, input.ownerId, next.department, input.status, input.portalMembers];
    if (old) {
      await tx.query("update contract set ref = $2, client = $3, title = $4, currency = $5, value = $6, fee_type = $7, start_date = $8, end_date = $9, notice_days = $10, terms = $11, penalties = $12, resources = $13, disputes = $14, obligations = $15::jsonb, kpi_ids = $16::text[], owner_id = $17, department = $18, status = $19, portal_members = $20::text[], version = version + 1, updated_at = now() where id = $1", [old.id, ...values]);
      return { id: old.id };
    }
    const [row] = await tx.query<{ id: string }>("insert into contract(tenant_id, ref, client, title, currency, value, fee_type, start_date, end_date, notice_days, terms, penalties, resources, disputes, obligations, kpi_ids, owner_id, department, status, portal_members) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15::jsonb, $16::text[], $17, $18, $19, $20::text[]) returning id", [actor.tenantId, ...values]);
    return { id: row.id };
  });
}

const target = { contractId: id, period: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Choose a month.") };
export const periodSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("deliver"), ...target, entitled: money, delivered: z.number().nullable(), deliveryNote: z.string().trim().max(2000).default("") }),
  z.object({ action: z.literal("verify"), ...target }),
  z.object({ action: z.literal("money"), ...target, earned: money, deductions: z.number().min(0).max(1e15).default(0), invoiceRef: z.string().trim().max(100).default(""), invoiced: money, invoiceDue: day.nullable(), paid: money, note: z.string().trim().max(2000).default("") }),
  z.object({ action: z.literal("reconcile"), ...target, note: z.string().trim().max(2000).default("") }),
]);

export function savePeriod(db: Database, actor: Actor, input: z.infer<typeof periodSchema>) {
  return withTenant(db, actor, async (tx) => {
    const c = await load(tx, actor, input.contractId, input.action === "deliver" || input.action === "verify");
    if ((input.action === "money" || input.action === "reconcile") && !finance(actor, c)) throw new AppError(403, "Only people who manage finance records can enter money.", "forbidden");
    if (input.period < c.start_date.slice(0, 7) || input.period > c.end_date.slice(0, 7)) throw new AppError(400, "That month is outside the contract dates.");
    const key = [c.id, input.period], me = actor.membershipId;
    const [old] = await tx.query<Period>(`select ${periodColumns} from contract_period where contract_id = $1 and period = $2 for update`, key);
    if (input.action === "deliver") {
      // Changing what was delivered needs a fresh check, and undoes any sign-off.
      await tx.query(`insert into contract_period(tenant_id, contract_id, period, entitled, delivered, delivery_note, delivered_by, updated_by) values ($1, $2, $3, $4, $5, $6, $7, $7)
        on conflict (tenant_id, contract_id, period) do update set entitled = excluded.entitled, delivered = excluded.delivered, delivery_note = excluded.delivery_note, delivered_by = excluded.delivered_by, updated_by = excluded.updated_by, updated_at = now(), verified_by = null, verified_at = null, reconciled_by = null, reconciled_at = null`,
      [actor.tenantId, ...key, input.entitled, input.delivered, input.deliveryNote, me]);
      return {};
    }
    if (input.action === "verify") {
      if (!old || old.delivered === null) throw new AppError(409, "Record the delivery first.", "wrong_state");
      if (old.delivered_by === me) throw new AppError(403, "Someone else has to verify what you recorded.", "forbidden");
      await tx.query("update contract_period set verified_by = $3, verified_at = now(), updated_by = $3, updated_at = now() where contract_id = $1 and period = $2", [...key, me]);
      return {};
    }
    if (input.action === "money") {
      await tx.query(`insert into contract_period(tenant_id, contract_id, period, earned, deductions, invoice_ref, invoiced, invoice_due, paid, note, updated_by) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
        on conflict (tenant_id, contract_id, period) do update set earned = excluded.earned, deductions = excluded.deductions, invoice_ref = excluded.invoice_ref, invoiced = excluded.invoiced, invoice_due = excluded.invoice_due, paid = excluded.paid, note = excluded.note, updated_by = excluded.updated_by, updated_at = now(), reconciled_by = null, reconciled_at = null`,
      [actor.tenantId, ...key, input.earned, input.deductions, input.invoiceRef, input.invoiced, input.invoiceDue, input.paid, input.note, me]);
      return {};
    }
    if (!old) throw new AppError(409, "There is nothing to reconcile yet.", "wrong_state");
    const open = [...discrepancies(old, await today(tx)).map((d) => d.text), ...(old.paid === null ? ["No payment recorded"] : old.invoiced !== null && old.paid < old.invoiced ? ["Not paid in full"] : [])];
    if (open.length && !input.note) throw new AppError(409, `These do not match yet: ${open.join("; ")}. Explain why to sign off anyway.`, "unexplained");
    await tx.query("update contract_period set reconciled_by = $3, reconciled_at = now(), note = case when $4 = '' then note else $4 end, updated_by = $3, updated_at = now() where contract_id = $1 and period = $2", [...key, me, input.note]);
    return {};
  });
}

export const packSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("prepare"), contractId: id, title: z.string().trim().min(1, "Name the pack.").max(200), summary: long, kpiIds: z.array(id).max(50).default([]), from: target.period, to: target.period, includeMoney: z.boolean().default(false), issueIds: z.array(id).max(100).default([]) }),
  z.object({ action: z.enum(["publish", "withdraw"]), packId: id }),
]);
/** Copies only what was chosen, so later changes inside Titan never appear to the client by accident. */
export function changePack(db: Database, actor: Actor, input: z.infer<typeof packSchema>) {
  return withTenant(db, actor, async (tx) => {
    if (input.action !== "prepare") {
      const [p] = await tx.query<{ id: string; contract_id: string; published_at: string | null; withdrawn_at: string | null }>("select id, contract_id, published_at, withdrawn_at from contract_pack where id = $1", [input.packId]);
      if (!p) throw new AppError(404, "Pack not found.", "not_found");
      const c = await load(tx, actor, p.contract_id, true);
      if (input.action === "withdraw") { await tx.query("update contract_pack set withdrawn_at = now() where id = $1 and withdrawn_at is null", [p.id]); return {}; }
      if (p.published_at || p.withdrawn_at) throw new AppError(409, "This pack was already shared or withdrawn.", "wrong_state");
      await tx.query("update contract_pack set published_at = now(), published_by = $2 where id = $1", [p.id, actor.membershipId]);
      for (const to of c.portal_members) await notify(tx, actor.tenantId, { to, kind: "client_pack", category: "updates", title: "A new report has been shared with you", link: `/client-reports?id=${p.id}`, key: `pack:${p.id}`, meta: { action: "Open the report." } });
      return {};
    }
    const c = await load(tx, actor, input.contractId, true);
    const kpis: Kpi[] = (await visibleKpis(tx, actor)).filter((k) => input.kpiIds.includes(k.id) && c.kpi_ids.includes(k.id));
    if (kpis.length !== new Set(input.kpiIds).size) throw new AppError(400, "Choose KPIs that belong to this contract.");
    const figures = await measured(tx, kpis);
    const issues = [];
    for (const issue of new Set(input.issueIds)) {
      const [f] = await tx.query<{ ref: string; title: string; status: string }>("select ref, title, status from flag where id = $1 and not confidential", [issue]);
      if (!f || !(await canSeeFlag(tx, actor, issue))) throw new AppError(404, "Issue not found.", "not_found");
      issues.push(f);
    }
    const periods = await tx.query<Period>(`select ${periodColumns} from contract_period where contract_id = $1 and period between $2 and $3 order by period`, [c.id, input.from, input.to]);
    const content = {
      client: c.client, contract: c.title, ref: c.ref, currency: c.currency, from: input.from, to: input.to, summary: input.summary,
      kpis: kpis.map((k) => ({ name: k.name, unit: k.unit, target: k.target, value: figures.get(k.id)!.missing ? null : figures.get(k.id)!.value, rating: figures.get(k.id)!.rating, period: figures.get(k.id)!.period })),
      // Only checked delivery leaves the organisation.
      delivery: periods.map((p) => ({ period: p.period, delivered: p.verified_at ? p.delivered : null, verified: Boolean(p.verified_at), ...(input.includeMoney ? { invoiced: p.invoiced, paid: p.paid } : {}) })), issues,
    };
    const [row] = await tx.query<{ id: string }>("insert into contract_pack(tenant_id, contract_id, title, content, created_by) values ($1, $2, $3, $4::jsonb, $5) returning id", [actor.tenantId, c.id, input.title, JSON.stringify(content), actor.membershipId]);
    return { id: row.id, content };
  });
}
/** What an outside client sees: shared packs on contracts they were named on, and nothing else. */
export function clientPacks(db: Database, actor: Actor) {
  return withTenant(db, actor, (tx) => tx.query(`select p.id, p.title, p.content, p.published_at as "publishedAt" from contract_pack p join contract c on c.id = p.contract_id where $1 = any(c.portal_members) and p.published_at is not null and p.withdrawn_at is null order by p.published_at desc`, [actor.membershipId]));
}

/** Warns owners 30 days before notice is due, and when obligations fall due. */
export async function runContracts(tx: Tx, tenantId: string, now: string): Promise<number> {
  let sent = 0;
  for (const c of await tx.query<Contract>(`select ${contractColumns} from contract c where c.status = 'active' and c.owner_id is not null`)) {
    const note = async (key: string, title: string, due: string) => { if (await notify(tx, tenantId, { to: c.owner_id!, kind: "contract", category: "tasks", title, body: `${c.client}, ${c.ref}. Due ${due}.`, link: `/contracts?id=${c.id}`, key: `contract:${c.id}:${key}`, meta: { ref: c.ref, due, action: "Open the contract." } })) sent++; };
    const noticeBy = addDays(c.end_date, -c.notice_days);
    if (now >= addDays(noticeBy, -30) && now <= c.end_date) await note(`notice:${c.end_date}`, `Decide whether to renew: ${c.title}`, noticeBy);
    for (const o of c.obligations) if (!o.done && o.due && now >= addDays(o.due, -7)) await note(`obligation:${o.id}:${o.due}`, `Contract obligation due: ${o.text}`, o.due);
  }
  return sent;
}
