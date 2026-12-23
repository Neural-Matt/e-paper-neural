import type { CollectionKey } from "@/data/types";
import { assertDeletable, planAction } from "./commitments";
import type { Database, Tx } from "./db";
import { can, collections, Scope, scopeFor } from "./permissions";
import { Actor, AppError, withTenant } from "./tenancy";

export interface StoredRecord {
  collection: CollectionKey;
  id: string;
  version: number;
  data: Record<string, unknown> & { id: string };
}
interface Row { collection: CollectionKey; id: string; version: number; data: Record<string, unknown>; owner_id: string | null; department: string | null; participants: string[]; deleted: boolean }

const MAX_BYTES = 64 * 1024;
const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

function assertCollection(value: string): asserts value is CollectionKey {
  if (!collections.includes(value as CollectionKey)) throw new AppError(400, "Unknown record type.");
}

/** `reading` also lets in people attached to the record, such as its assigner or approver. */
export function inScope(actor: Actor, scope: Scope, row: { owner_id: string | null; department: string | null; participants?: string[] }, reading = false) {
  if (scope === "all") return true;
  if (scope === "none") return false;
  if (reading && row.participants?.includes(actor.membershipId)) return true;
  if (row.owner_id === actor.membershipId) return true;
  return scope === "department" && row.department !== null && actor.departments.includes(row.department);
}

/** The official name for a department, whatever spelling or short name was used. */
export async function officialDepartment(tx: Tx, actor: Actor, name: string | null | undefined) {
  if (!name?.trim() || actor.departments.includes(name)) return name?.trim() ? name : null;
  return (await tx.query<{ name: string | null }>("select official_department($1, $2) as name", [actor.tenantId, name]))[0].name;
}

const toStored = (r: Row): StoredRecord => ({ collection: r.collection, id: r.id, version: r.version, data: { ...r.data, id: r.id } });

/** Everything the actor may read. Scope is applied in SQL so that restricted rows never leave the database. */
export async function listRecords(db: Database, actor: Actor, only?: CollectionKey[]): Promise<StoredRecord[]> {
  const byScope: Record<Scope, CollectionKey[]> = { none: [], own: [], department: [], all: [] };
  for (const c of only ?? collections) byScope[scopeFor(actor.permissions, c, "read")].push(c);
  return withTenant(db, actor, async (tx) => {
    const rows = await tx.query<Row>(
      `select collection, id, version, data, owner_id, department, false as deleted from record
       where deleted_at is null and (collection = any($1::text[])
         or (collection = any($2::text[]) and (owner_id = $4 or $4 = any(participants) or department = any($5::text[])))
         or (collection = any($3::text[]) and (owner_id = $4 or $4 = any(participants))))
       order by created_at desc, id`,
      [byScope.all, byScope.department, byScope.own, actor.membershipId, actor.departments],
    );
    return rows.map(toStored);
  });
}

export async function writeRecord(tx: Tx, actor: Actor, collection: string, input: Record<string, unknown>, expectedVersion?: number, quiet = false): Promise<StoredRecord> {
  assertCollection(collection);
  const id = text(input.id) ?? crypto.randomUUID();
  if (id.length > 200) throw new AppError(400, "Record id is too long.");
  const data: Record<string, unknown> = { ...input, id };
  if (collection === "users" && id.startsWith("member:")) throw new AppError(400, "Members are managed in Settings, under Members.");

  const scope = scopeFor(actor.permissions, collection, "write");
  const [current] = await tx.query<Row>(
    "select collection, id, version, data, owner_id, department, participants, deleted_at is not null as deleted from record where collection = $1 and id = $2 for update",
    [collection, id],
  );
  if (current && !inScope(actor, scope, current)) {
    // Only confirm that a record exists to someone who is allowed to see it.
    const visible = !current.deleted && inScope(actor, scopeFor(actor.permissions, collection, "read"), current, true);
    throw visible ? new AppError(403, "You cannot change this record.", "forbidden") : new AppError(404, "Record not found.", "not_found");
  }
  if (current && expectedVersion !== undefined && current.version !== expectedVersion) {
    throw new AppError(409, "Someone else changed this record. Reload to see the latest version.", "conflict");
  }

  const ownerName = text(data.owner);
  const [owner] = ownerName
    ? await tx.query<{ id: string }>("select id from membership where lower(display_name) = lower($1) and status <> 'removed'", [ownerName])
    : [];
  const next = { owner_id: owner?.id ?? null, department: await officialDepartment(tx, actor, text(data.department) ?? text(data.businessArea)) };
  if (next.department && text(data.department)) data.department = next.department;
  if (!inScope(actor, scope, next)) throw new AppError(403, "You can only save records assigned to you or your department.", "forbidden");

  if (collection === "decisions") {
    const before = (current && !current.deleted && text(current.data.status)) || "Pending";
    if ((text(data.status) ?? "Pending") !== before && !can(actor.permissions, "decisions.decide")) {
      throw new AppError(403, "You do not have authority to decide this.", "forbidden");
    }
  }

  const plan = collection === "actions" ? await planAction(tx, actor, id, current, next.owner_id, data, quiet) : null;
  const json = JSON.stringify(data);
  if (Buffer.byteLength(json) > MAX_BYTES) throw new AppError(400, "Record is too large.");
  const [row] = await tx.query<Row>(
    `insert into record(tenant_id, collection, id, data, owner_id, department, created_by, updated_by, participants)
     values ($1, $2, $3, $4::jsonb, $5, $6, $7, $7, $8::text[])
     on conflict (tenant_id, collection, id) do update set data = excluded.data, owner_id = excluded.owner_id,
       department = excluded.department, participants = excluded.participants, updated_by = excluded.updated_by, updated_at = now(), deleted_at = null, version = record.version + 1
     returning collection, id, version, data, owner_id, department, false as deleted`,
    [actor.tenantId, collection, id, json, next.owner_id, next.department, actor.membershipId, plan?.participants ?? []],
  );
  await plan?.after();
  return toStored(row);
}

export function saveRecord(db: Database, actor: Actor, collection: string, data: Record<string, unknown>, expectedVersion?: number) {
  return withTenant(db, actor, (tx) => writeRecord(tx, actor, collection, data, expectedVersion));
}

/** All or nothing: one rejected record cancels the whole batch, so an import can never half-apply. */
export function saveMany(db: Database, actor: Actor, items: Array<{ collection: string; data: Record<string, unknown> }>) {
  if (items.length > 5000) throw new AppError(400, "Import at most 5,000 records at a time.");
  return withTenant(db, actor, async (tx) => {
    const saved: StoredRecord[] = [];
    for (const item of items) saved.push(await writeRecord(tx, actor, item.collection, item.data, undefined, true));
    return saved;
  });
}

export function deleteRecord(db: Database, actor: Actor, collection: string, id: string): Promise<void> {
  assertCollection(collection);
  return withTenant(db, actor, async (tx) => {
    const [row] = await tx.query<Row>("select collection, id, version, data, owner_id, department, participants, false as deleted from record where collection = $1 and id = $2 and deleted_at is null for update", [collection, id]);
    if (!row || !inScope(actor, scopeFor(actor.permissions, collection, "read"), row, true)) throw new AppError(404, "Record not found.", "not_found");
    if (!inScope(actor, scopeFor(actor.permissions, collection, "write"), row)) throw new AppError(403, "You cannot delete this record.", "forbidden");
    if (collection === "decisions" && (text(row.data.status) ?? "Pending") !== "Pending" && !can(actor.permissions, "decisions.decide")) {
      throw new AppError(403, "Only someone with decision authority can delete a decision that has been made.", "forbidden");
    }
    if (collection === "actions") await assertDeletable(tx, actor, id, row.owner_id);
    await tx.query("update record set deleted_at = now(), updated_at = now(), updated_by = $3, version = version + 1 where collection = $1 and id = $2", [collection, id, actor.membershipId]);
  });
}
