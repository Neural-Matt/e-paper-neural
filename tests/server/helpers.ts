import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { inject } from "vitest";
import { Database, fromPglite } from "@/server/db";
import { Actor, createTenant, resolveActor } from "@/server/tenancy";

export async function testDb() {
  return fromPglite(await PGlite.create({ loadDataDir: new Blob([await readFile(inject("snapshot"))]) }));
}
export async function addUser(db: Database, id: string) {
  await db.query("insert into auth_user(id, name, email) values ($1, $1, $2)", [id, `${id}@example.test`]);
}
export async function company(db: Database, name: string, adminId: string): Promise<Actor> {
  await addUser(db, adminId);
  const { tenantId } = await createTenant(db, { name, userId: adminId, displayName: adminId, email: `${adminId}@example.test` });
  return resolveActor(db, { id: adminId }, tenantId);
}
export async function addMember(db: Database, tenantId: string, id: string, role: string, unit?: string): Promise<Actor> {
  await addUser(db, id);
  let unitId: string | null = null;
  if (unit) {
    const [existing] = await db.query<{ id: string }>("select id from org_unit where tenant_id = $1 and name = $2", [tenantId, unit]);
    unitId = existing?.id ?? (await db.query<{ id: string }>("insert into org_unit(tenant_id, name, type) values ($1, $2, 'department') returning id", [tenantId, unit]))[0].id;
  }
  await db.query("insert into membership(tenant_id, user_id, display_name, email, role_key, org_unit_id) values ($1, $2, $2, $3, $4, $5)", [tenantId, id, `${id}@example.test`, role, unitId]);
  return resolveActor(db, { id }, tenantId);
}
