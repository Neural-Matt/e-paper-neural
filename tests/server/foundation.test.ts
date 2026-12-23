import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Database } from "@/server/db";
import { migrate } from "@/server/db/migrate";
import { deleteRecord, listRecords, saveMany, saveRecord } from "@/server/records";
import { Actor, resolveActor, withTenant } from "@/server/tenancy";
import { addMember, company, testDb } from "./helpers";

let db: Database;
let a: Actor, b: Actor, employee: Actor, financeHead: Actor, auditor: Actor;
const ids = (rows: Array<{ id: string }>) => rows.map((r) => r.id).sort();

beforeAll(async () => {
  db = await testDb();
  a = await company(db, "Alpha", "alice");
  b = await company(db, "Beta", "bob");
  employee = await addMember(db, a.tenantId, "emma", "employee", "Operations");
  financeHead = await addMember(db, a.tenantId, "frank", "head_of_department", "Finance");
  auditor = await addMember(db, a.tenantId, "audrey", "auditor");
  await saveMany(db, a, [
    { collection: "actions", data: { id: "a1", title: "Emma's action", owner: "emma", department: "Operations" } },
    { collection: "actions", data: { id: "a2", title: "Frank's action", owner: "frank", department: "Finance" } },
    { collection: "financeLedger", data: { id: "f1", category: "Payroll", department: "Finance", budget: 1, actual: 2 } },
    { collection: "decisions", data: { id: "d1", title: "Hire", owner: "emma", businessArea: "Finance", status: "Pending" } },
  ]);
  await saveRecord(db, b, "actions", { id: "b1", title: "Beta secret", owner: "bob" });
});
afterAll(() => db.close());

describe("tenant isolation (Scenario G)", () => {
  it("never lists another company's records", async () => {
    expect(ids(await listRecords(db, a))).toEqual(["a1", "a2", "d1", "f1"]);
    expect(ids(await listRecords(db, b))).toEqual(["b1"]);
  });
  it("cannot delete another company's record by id", async () => {
    await expect(deleteRecord(db, a, "actions", "b1")).rejects.toMatchObject({ status: 404 });
  });
  it("writing a known foreign id creates a separate record and leaves the original alone", async () => {
    await saveRecord(db, b, "actions", { id: "a1", title: "Beta's own a1", owner: "bob" });
    expect((await listRecords(db, a, ["actions"])).find((r) => r.id === "a1")?.data.title).toBe("Emma's action");
    await deleteRecord(db, b, "actions", "a1");
    expect(ids(await listRecords(db, a, ["actions"]))).toContain("a1");
  });
  it("refuses to resolve a user into a company they do not belong to", async () => {
    await expect(resolveActor(db, { id: "alice" }, b.tenantId)).rejects.toMatchObject({ status: 403 });
  });
  it("is enforced by the database even when a query forgets to filter", async () => {
    for (const table of ["record", "membership", "role", "org_unit", "audit_log", "notification", "invitation", "member_state"]) {
      const rows = await withTenant(db, a, (tx) => tx.query<{ tenant_id: string }>(`select tenant_id from ${table}`));
      expect(rows.every((r) => r.tenant_id === a.tenantId), table).toBe(true);
    }
    expect(await withTenant(db, a, (tx) => tx.query("select id from tenant"))).toEqual([{ id: a.tenantId }]);
    await expect(withTenant(db, a, (tx) => tx.query("insert into record(tenant_id, collection, id, data) values ($1, 'actions', 'x', '{}')", [b.tenantId]))).rejects.toThrow(/row-level security/);
  });
  it("gives request code no access to credentials or sessions", async () => {
    for (const table of ["auth_user", "auth_session", "auth_account", "auth_two_factor"]) {
      await expect(withTenant(db, a, (tx) => tx.query(`select * from ${table}`)), table).rejects.toThrow(/permission denied/);
    }
  });
});

describe("roles and record scope", () => {
  it("employees see only their own work and no finance", async () => {
    expect(ids(await listRecords(db, employee))).toEqual(["a1"]);
  });
  it("department heads see their department only", async () => {
    expect(ids(await listRecords(db, financeHead))).toEqual(["a2", "d1", "f1"]);
  });
  it("employees cannot reach, reassign or create other people's records", async () => {
    await expect(saveRecord(db, employee, "actions", { id: "a2", title: "x", owner: "emma" })).rejects.toMatchObject({ status: 404 });
    await expect(saveRecord(db, employee, "actions", { id: "a1", title: "x", owner: "frank" })).rejects.toMatchObject({ status: 403 });
    await expect(saveRecord(db, employee, "actions", { title: "x", owner: "frank" })).rejects.toMatchObject({ status: 403 });
    await expect(saveRecord(db, employee, "financeLedger", { title: "x", owner: "emma" })).rejects.toMatchObject({ status: 403 });
  });
  it("read-only roles cannot write", async () => {
    await expect(saveRecord(db, auditor, "actions", { id: "a1", title: "x", owner: "emma" })).rejects.toMatchObject({ status: 403 });
    await expect(deleteRecord(db, auditor, "actions", "a1")).rejects.toMatchObject({ status: 403 });
  });
  it("only people with decision authority can decide", async () => {
    const pm = await addMember(db, a.tenantId, "pat", "project_manager", "Projects");
    await saveRecord(db, pm, "decisions", { id: "d2", title: "Scope", owner: "pat", status: "Pending" });
    await expect(saveRecord(db, pm, "decisions", { id: "d2", title: "Scope", owner: "pat", status: "Approved" })).rejects.toMatchObject({ status: 403 });
    await expect(saveRecord(db, pm, "decisions", { id: "d3", title: "Pre-approved", owner: "pat", status: "Approved" })).rejects.toMatchObject({ status: 403 });
    expect((await saveRecord(db, financeHead, "decisions", { id: "d1", title: "Hire", owner: "emma", businessArea: "Finance", status: "Approved" })).data.status).toBe("Approved");
  });
  it("a made decision cannot be deleted without decision authority", async () => {
    const pam = await addMember(db, a.tenantId, "pam", "project_manager", "Projects");
    await saveRecord(db, a, "decisions", { id: "d9", title: "Made", owner: "pam", status: "Approved" });
    await expect(deleteRecord(db, pam, "decisions", "d9")).rejects.toMatchObject({ status: 403 });
    await deleteRecord(db, a, "decisions", "d9");
  });
  it("a removed member can be added again", async () => {
    const rita = await addMember(db, a.tenantId, "rita", "employee");
    await db.query("update membership set status = 'removed' where id = $1", [rita.membershipId]);
    await db.query("insert into membership(tenant_id, user_id, display_name, email, role_key) values ($1, 'rita', 'rita', 'rita@example.test', 'auditor')", [a.tenantId]);
    expect((await resolveActor(db, { id: "rita" }, a.tenantId)).roleKey).toBe("auditor");
  });
  it("suspended members lose access at once", async () => {
    const temp = await addMember(db, a.tenantId, "tom", "employee");
    await db.query("update membership set status = 'suspended' where tenant_id = $1 and id = $2", [a.tenantId, temp.membershipId]);
    await expect(resolveActor(db, { id: "tom" }, a.tenantId)).rejects.toMatchObject({ status: 403 });
  });
  it("enforces two-step verification when the company requires it", async () => {
    await db.query("update tenant set require_mfa = true where id = $1", [b.tenantId]);
    await expect(resolveActor(db, { id: "bob" }, b.tenantId)).rejects.toMatchObject({ code: "mfa_required" });
    await expect(resolveActor(db, { id: "bob", twoFactorEnabled: true }, b.tenantId)).resolves.toBeTruthy();
    await db.query("update tenant set require_mfa = false where id = $1", [b.tenantId]);
  });
});

describe("data safety", () => {
  it("detects conflicting edits", async () => {
    const first = await saveRecord(db, a, "projects", { id: "p1", name: "One" });
    await saveRecord(db, a, "projects", { id: "p1", name: "Two" }, first.version);
    await expect(saveRecord(db, a, "projects", { id: "p1", name: "Stale" }, first.version)).rejects.toMatchObject({ status: 409 });
  });
  it("rolls back a whole batch when one record fails", async () => {
    await expect(saveMany(db, a, [{ collection: "actions", data: { id: "ok1", title: "ok" } }, { collection: "nonsense", data: { id: "bad" } }])).rejects.toMatchObject({ status: 400 });
    expect(ids(await listRecords(db, a, ["actions"]))).not.toContain("ok1");
  });
  it("soft-deletes, and saving again restores (Undo)", async () => {
    await saveRecord(db, a, "tasks", { id: "t1", title: "Task" });
    await deleteRecord(db, a, "tasks", "t1");
    expect(await listRecords(db, a, ["tasks"])).toEqual([]);
    await saveRecord(db, a, "tasks", { id: "t1", title: "Task" });
    expect(ids(await listRecords(db, a, ["tasks"]))).toEqual(["t1"]);
  });
  it("audits every change with the actor, before and after", async () => {
    const rows = await withTenant(db, a, (tx) => tx.query<{ action: string; actor_id: string; before: { data: { name: string } } | null; after: { data: { name: string } } }>("select action, actor_id, before, after from audit_log where entity = 'record:projects' and entity_id = 'p1' order by id"));
    expect(rows.map((r) => [r.action, r.before?.data.name, r.after.data.name])).toEqual([["insert", undefined, "One"], ["update", "One", "Two"]]);
    expect(rows.every((r) => r.actor_id === a.membershipId)).toBe(true);
  });
  it("keeps the audit log append-only, even for the database owner", async () => {
    await expect(withTenant(db, a, (tx) => tx.query("delete from audit_log"))).rejects.toThrow(/permission denied/);
    await expect(withTenant(db, a, (tx) => tx.query("insert into audit_log(tenant_id, action, entity) values ($1, 'fake', 'x')", [a.tenantId]))).rejects.toThrow(/permission denied/);
    await expect(db.query("update audit_log set action = 'x'")).rejects.toThrow(/append-only/);
    await expect(db.query("delete from audit_log")).rejects.toThrow(/append-only/);
    await expect(db.exec("truncate audit_log")).rejects.toThrow(/append-only/);
  });
  it("re-running migrations changes nothing", async () => {
    expect(await migrate(db)).toEqual([]);
  });
});
