import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { parseCsv } from "@/lib/csv";
import type { Database, Tx } from "./db";
import { actorIn } from "./flow";
import { logEvent, notify } from "./notify";
import { can } from "./permissions";
import { assertPublicUrl } from "./route-guard";
import { Actor, AppError, requireCapability, withTenant } from "./tenancy";
import { openTracker, RowProblem, writeRows } from "./trackers";

const id = z.string().min(1).max(100), MAX_BYTES = 10 * 1024 * 1024, MAX_ROWS = 20_000;
export const connectorSchema = z.object({
  id: id.optional(), name: z.string().trim().min(1, "Name the connection.").max(120), kind: z.enum(["pull", "webhook"]), url: z.string().trim().max(2000).default(""), format: z.enum(["json", "csv"]).default("json"), rowsPath: z.string().trim().max(200).default(""),
  authHeader: z.string().trim().max(60).regex(/^[A-Za-z0-9-]*$/, "Use a header name such as Authorization.").default(""), secret: z.string().max(4000).optional(), trackerId: id, mapping: z.array(z.object({ from: z.string().trim().min(1).max(200), to: z.string().min(1).max(60) })).min(1, "Match at least one column.").max(100), everyMinutes: z.number().int().min(15).max(44_640).default(1440), active: z.boolean().default(true),
}).refine((c) => c.kind !== "pull" || /^https:\/\//i.test(c.url), "The address must start with https://.");
interface Connector { id: string; name: string; kind: string; url: string; format: string; rows_path: string; auth_header: string; secret: string; tracker_id: string; mapping: Array<{ from: string; to: string }>; every_minutes: number; owner_id: string; active: boolean; failures: number }

const master = () => { const key = process.env.TITAN_ENCRYPTION_KEY || process.env.BETTER_AUTH_SECRET || ""; if (key.length < 32) throw new AppError(409, "The server needs an encryption key before it can store access keys.", "no_key"); return Buffer.from(hkdfSync("sha256", key, "", "titan-connector", 32)); };
export function seal(value: string) { const iv = randomBytes(12), c = createCipheriv("aes-256-gcm", master(), iv), body = Buffer.concat([c.update(value, "utf8"), c.final()]); return [iv, c.getAuthTag(), body].map((b) => b.toString("base64url")).join("."); }
export function unseal(value: string) { const [iv, tag, body] = value.split(".").map((v) => Buffer.from(v, "base64url")), d = createDecipheriv("aes-256-gcm", master(), iv); d.setAuthTag(tag); return Buffer.concat([d.update(body), d.final()]).toString("utf8"); }
const digest = (v: string) => createHash("sha256").update(v).digest("hex");

export function saveConnector(db: Database, actor: Actor, input: z.infer<typeof connectorSchema>) {
  requireCapability(actor, "data.import");
  return withTenant(db, actor, async (tx) => {
    const t = await openTracker(tx, actor, input.trackerId, "manage"), keys = new Set(t.fields.filter((f) => f.type !== "formula").map((f) => f.key));
    if (input.mapping.some((m) => !keys.has(m.to)) || new Set(input.mapping.map((m) => m.to)).size !== input.mapping.length) throw new AppError(400, "Match each tracker column once.");
    // Without a key, every run would add the same rows again.
    if (!t.key_field || !input.mapping.some((m) => m.to === t.key_field)) throw new AppError(400, "Set the tracker's key column first, and match it, so that repeated runs update rows instead of duplicating them.");
    const token = input.kind === "webhook" && !input.id ? randomBytes(32).toString("base64url") : null;
    const secret = token ? digest(token) : input.kind === "pull" && input.secret ? seal(input.secret) : null;
    const values = [input.name, input.url, input.format, input.rowsPath, input.authHeader, input.trackerId, JSON.stringify(input.mapping), input.everyMinutes, actor.membershipId, input.active];
    if (input.id) {
      const [old] = await tx.query<Connector>("select * from connector where id = $1 for update", [input.id]);
      if (!old) throw new AppError(404, "Connection not found.", "not_found");
      if (old.kind !== input.kind) throw new AppError(400, "Create a new connection to change its type.");
      // A stored key must never be sent to a new address by someone who does not know it.
      if (old.kind === "pull" && old.secret && !input.secret && new URL(old.url).origin !== new URL(input.url).origin) throw new AppError(400, "Enter the access key again, because the address has changed.");
      await tx.query("update connector set name = $2, url = $3, format = $4, rows_path = $5, auth_header = $6, tracker_id = $7, mapping = $8::jsonb, every_minutes = $9, owner_id = $10, active = $11, secret = coalesce($12, secret), failures = 0, next_at = now() where id = $1", [old.id, ...values, secret]);
      await logEvent(tx, actor.tenantId, actor.membershipId, "connector", old.id, "changed", { name: input.name, active: input.active });
      return { id: old.id };
    }
    const [row] = await tx.query<{ id: string }>("insert into connector(tenant_id, kind, name, url, format, rows_path, auth_header, tracker_id, mapping, every_minutes, owner_id, active, secret, next_at) values ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11, $12, $13, now()) returning id", [actor.tenantId, input.kind, ...values, secret ?? ""]);
    await logEvent(tx, actor.tenantId, actor.membershipId, "connector", row.id, "created", { name: input.name });
    // Shown once. Only a fingerprint is stored.
    return { id: row.id, token };
  });
}
/** Deletes a connection, forgets its access key, or replaces its token. Rows already imported stay in the tracker. */
export function changeConnector(db: Database, actor: Actor, connectorId: string, action: "delete" | "forgetKey" | "newToken") {
  requireCapability(actor, "data.import");
  return withTenant(db, actor, async (tx) => {
    const [c] = await tx.query<Connector>("select * from connector where id = $1 for update", [connectorId]);
    if (!c) throw new AppError(404, "Connection not found.", "not_found");
    await openTracker(tx, actor, c.tracker_id, "manage");
    if ((action === "newToken") !== (c.kind === "webhook") && action !== "delete") throw new AppError(400, "This does not apply to this type of connection.");
    const token = action === "newToken" ? randomBytes(32).toString("base64url") : null;
    if (action === "delete") await tx.query("delete from connector where id = $1", [c.id]);
    else await tx.query("update connector set secret = $2 where id = $1", [c.id, token ? digest(token) : ""]);
    await logEvent(tx, actor.tenantId, actor.membershipId, "connector", c.id, action, { name: c.name });
    return { token };
  });
}
export function listConnectors(db: Database, actor: Actor) {
  return withTenant(db, actor, async (tx) => {
    if (!can(actor.permissions, "data.import")) return [];
    const rows = await tx.query<{ id: string; trackerId: string }>(`select c.id, c.name, c.kind, c.url, c.format, c.rows_path as "rowsPath", c.auth_header as "authHeader", c.secret <> '' as "hasSecret", c.tracker_id as "trackerId", c.mapping, c.every_minutes as "everyMinutes", c.active, c.status, c.failures, c.last_attempt as "lastAttempt", c.last_success as "lastSuccess", case when c.active and c.kind = 'pull' then c.next_at end as "nextAt", m.display_name as owner from connector c join membership m on m.id = c.owner_id order by c.name`);
    const out = [];
    for (const c of rows) {
      const t = await openTracker(tx, actor, c.trackerId, "view").catch((e) => { if (e instanceof AppError) return null; throw e; });
      if (!t) continue;
      const runs = await tx.query<{ received: number; rejected: number; status: string }>(`select started_at as at, status, message, received, created, updated, rejected, problems, tracker_rows as "trackerRows" from connector_run where connector_id = $1 order by id desc limit 20`, [c.id]), last = runs.find((r) => r.status !== "failed");
      // A plain share of rows accepted in the last completed run. Null when there is nothing to measure.
      out.push({ ...c, tracker: t.name, runs, quality: last?.received ? Math.round(((last.received - last.rejected) / last.received) * 1000) / 10 : null });
    }
    return out;
  });
}

const dig = (value: unknown, path: string): unknown => (path ? path.split(".").reduce<unknown>((v, k) => (v && typeof v === "object" && Object.hasOwn(v, k) ? (v as Record<string, unknown>)[k] : undefined), value) : value);
export function readRows(body: string, format: string, path: string): Record<string, unknown>[] {
  if (format === "csv") { const [head, ...rows] = parseCsv(body).filter((r) => r.some((v) => v.trim())); return rows.map((r) => Object.fromEntries((head ?? []).map((h, i) => [h.trim(), r[i] ?? ""]))); }
  let json: unknown;
  try { json = JSON.parse(body); } catch { throw new AppError(400, "The reply was not valid JSON."); }
  const rows = dig(json, path);
  if (!Array.isArray(rows)) throw new AppError(400, path ? `There is no list at "${path}".` : "The reply is not a list. Say where the list is.");
  return rows.filter((r): r is Record<string, unknown> => Boolean(r) && typeof r === "object");
}
async function download(c: Connector) {
  await assertPublicUrl(c.url);
  const headers: Record<string, string> = { Accept: c.format === "csv" ? "text/csv" : "application/json" };
  if (c.secret) headers[c.auth_header || "Authorization"] = unseal(c.secret);
  const response = await fetch(c.url, { headers, redirect: "error", signal: AbortSignal.timeout(20_000), cache: "no-store" }).catch(() => { throw new AppError(400, "The address could not be reached, or it redirects somewhere else."); });
  if (!response.ok) { await response.body?.cancel(); throw new AppError(400, response.status === 401 || response.status === 403 ? "The other system refused the access key." : `The other system answered with error ${response.status}.`); }
  const chunks: Uint8Array[] = []; let size = 0;
  if (response.body) for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) { size += chunk.length; if (size > MAX_BYTES) throw new AppError(400, "The reply is larger than 10 MB."); chunks.push(chunk); }
  return Buffer.concat(chunks).toString("utf8");
}

/** Good rows are saved, bad rows are rejected and listed. Uses the owner's current access. */
async function store(tx: Tx, tenantId: string, c: Connector, rows: Record<string, unknown>[]) {
  const owner = await actorIn(tx, tenantId, c.owner_id);
  if (!owner || !can(owner.permissions, "data.import")) throw new AppError(403, "The person who set this up can no longer import data.");
  if (rows.length > MAX_ROWS) throw new AppError(400, `More than ${MAX_ROWS.toLocaleString("en-GB")} rows were received.`);
  const t = await openTracker(tx, owner, c.tracker_id, "edit");
  const mapped = rows.map((r) => ({ data: Object.fromEntries(c.mapping.map((m) => { const v = Object.hasOwn(r, m.from) ? r[m.from] : dig(r, m.from); return [m.to, v !== null && typeof v === "object" ? JSON.stringify(v) : v]; })) }));
  const key = t.key_field!, problems: RowProblem[] = [], seen = new Map<string, number>();
  // When one key arrives twice, the last one wins and the earlier one is reported.
  mapped.forEach((r, i) => { const k = String(r.data[key] ?? "").trim().toLowerCase(); if (!k) { problems.push({ row: i + 1, errors: ["The key column is empty."] }); return; } if (seen.has(k)) problems.push({ row: seen.get(k)! + 1, errors: [`"${k}" arrived again later in the same run.`] }); seen.set(k, i); });
  const positions = [...seen.values()].sort((a, b) => a - b), first = await writeRows(tx, owner, t, positions.map((i) => mapped[i]), MAX_ROWS), bad = new Set(first.problems.map((p) => p.row - 1));
  for (const p of first.problems) problems.push({ row: positions[p.row - 1] + 1, errors: p.errors });
  const good = bad.size ? positions.filter((_, i) => !bad.has(i)) : [];
  const saved = bad.size ? (good.length ? await writeRows(tx, owner, t, good.map((i) => mapped[i]), MAX_ROWS) : { created: 0, updated: 0 }) : first;
  const [{ n }] = await tx.query<{ n: number }>("select count(*)::int as n from tracker_row where tracker_id = $1 and deleted_at is null", [t.id]);
  return { received: rows.length, created: saved.created, updated: saved.updated, rejected: new Set(problems.map((p) => p.row)).size, problems: problems.sort((a, b) => a.row - b.row).slice(0, 100), trackerRows: n };
}
/** A run counts as successful only when rows really arrived and were checked. There is no manual way to mark it so. */
async function record(db: Database, tenantId: string, c: Connector, work: () => Promise<Record<string, unknown>[]>, now: Date) {
  try {
    const rows = await work();
    return await withTenant(db, { tenantId, membershipId: c.owner_id }, async (tx) => {
      const r = await store(tx, tenantId, c, rows), status = r.received && r.rejected === r.received ? "failed" : r.rejected || !r.received ? "partly" : "ok";
      const message = status === "failed" ? "Every row was rejected." : r.received ? "" : "Nothing was received.";
      await tx.query("insert into connector_run(tenant_id, connector_id, status, received, created, updated, rejected, problems, tracker_rows, message) values ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10)", [tenantId, c.id, status, r.received, r.created, r.updated, r.rejected, JSON.stringify(r.problems), r.trackerRows, message]);
      await tx.query("update connector set status = $2, failures = case when $2 = 'failed' then failures + 1 else 0 end, last_attempt = $3, last_success = case when $4 then $3 else last_success end, next_at = $3::timestamptz + make_interval(mins => every_minutes) where id = $1", [c.id, status, now, r.received > r.rejected]);
      return { status, message, ...r };
    });
  } catch (error) {
    if (!(error instanceof AppError)) console.error("[titan] connection failed", c.id, error);
    const message = error instanceof AppError ? error.message : "Something went wrong.", failures = c.failures + 1;
    await withTenant(db, { tenantId }, async (tx) => {
      await tx.query("insert into connector_run(tenant_id, connector_id, status, message) values ($1, $2, 'failed', $3)", [tenantId, c.id, message]);
      // Waits longer after each failure, but never longer than the normal interval.
      await tx.query("update connector set status = 'failed', failures = $2, last_attempt = $3, next_at = $3::timestamptz + make_interval(mins => least(every_minutes, 15 * (2 ^ least($2, 8))::int)) where id = $1", [c.id, failures, now]);
      if (failures === 3) await notify(tx, tenantId, { to: c.owner_id, kind: "connection_failed", category: "system", title: `A data connection keeps failing: ${c.name}`, body: message, link: `/connections?id=${c.id}`, key: `connector:${c.id}:${now.toISOString().slice(0, 10)}`, meta: { action: "Check the connection." } });
    });
    return { status: "failed", message };
  }
}
export async function runNow(db: Database, actor: Actor, connectorId: string) {
  requireCapability(actor, "data.import");
  const c = await withTenant(db, actor, async (tx) => { const [row] = await tx.query<Connector>("select * from connector where id = $1", [connectorId]); if (!row) throw new AppError(404, "Connection not found.", "not_found"); await openTracker(tx, actor, row.tracker_id, "edit"); return row; });
  if (c.kind !== "pull") throw new AppError(400, "This connection waits for the other system to send data.");
  return record(db, actor.tenantId, c, async () => readRows(await download(c), c.format, c.rows_path), new Date());
}
export async function runConnectors(db: Database, tenantId: string, now: Date, deadline: number) {
  // Claiming a connection moves its next run on first, so overlapping schedulers cannot both run it.
  const due = await withTenant(db, { tenantId }, (tx) => tx.query<Connector>("update connector set next_at = $1::timestamptz + interval '15 minutes' where id in (select id from connector where active and kind = 'pull' and next_at <= $1 order by next_at limit 5 for update skip locked) returning *", [now]));
  for (const c of due) if (Date.now() < deadline) await record(db, tenantId, c, async () => readRows(await download(c), c.format, c.rows_path), now);
  return due.length;
}
/** Data sent by another system. The address alone gives no access: the token must match too. */
export async function receive(db: Database, connectorId: string, token: string, body: string) {
  const [c] = await db.query<Connector & { tenant_id: string }>("select * from connector where id = $1 and kind = 'webhook' and active", [connectorId]);
  if (!c || !timingSafeEqual(Buffer.from(digest(token)), Buffer.from(c.secret))) throw new AppError(401, "Not authorised.", "unauthenticated");
  if (Buffer.byteLength(body) > MAX_BYTES) throw new AppError(400, "Send up to 10 MB at a time.");
  return record(db, c.tenant_id, c, async () => { const t = body.trimStart(); return readRows(c.format === "json" && t.startsWith("{") && !c.rows_path ? `[${body}]` : body, c.format, c.rows_path); }, new Date());
}
