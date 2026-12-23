import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { deleteRole, deleteUnit, getAdmin, listAudit, permissionSchema, saveRole, saveUnit, updateMember, updateTenant } from "@/server/admin";
import type { Database } from "@/server/db";
import { defaultRoles, PermissionSet } from "@/server/permissions";
import { deleteRecord, listRecords, saveRecord } from "@/server/records";
import { Actor, resolveActor } from "@/server/tenancy";
import { addMember, company, testDb } from "./helpers";

let db: Database, alice: Actor, bob: Actor, emma: Actor, other: Actor, root: string, ops: string;
const again = (a: Actor) => resolveActor(db, { id: a.userId }, a.tenantId);
const perms = (key: string) => structuredClone(defaultRoles.find((r) => r.key === key)!.permissions);
type Admin = { units: Array<{ id: string; name: string; type: string }>; roles: Array<{ key: string }>; members: Array<{ id: string; managerId: string | null }> };
const admin = async (a: Actor) => (await getAdmin(db, a)) as unknown as Admin;

beforeAll(async () => {
  db = await testDb();
  alice = await company(db, "Alpha", "alice");
  other = await company(db, "Beta", "zoe");
  bob = await addMember(db, alice.tenantId, "bob", "super_admin");
  emma = await addMember(db, alice.tenantId, "emma", "employee", "Operations");
  const units = (await admin(alice)).units;
  root = units.find((u) => u.type === "group")!.id;
  ops = units.find((u) => u.name === "Operations")!.id;
});
afterAll(() => db.close());

describe("access cannot be escalated", () => {
  it("keeps ordinary members out of every admin action", async () => {
    expect(() => getAdmin(db, emma)).toThrow(/permission/);
    expect(() => updateMember(db, emma, { id: emma.membershipId, role: "super_admin" })).toThrow(/permission/);
    expect(() => saveUnit(db, emma, { name: "X", type: "team", parentId: root })).toThrow(/permission/);
    expect(() => saveRole(db, emma, { name: "X", permissions: perms("employee") })).toThrow(/permission/);
    expect(() => listAudit(db, emma, {})).toThrow(/permission/);
  });
  it("a limited people manager cannot create, change or promote to someone more powerful", async () => {
    const hr: PermissionSet = { ...perms("employee"), capabilities: ["ai.use", "members.manage", "roles.manage"] };
    const { key } = await saveRole(db, alice, { name: "HR", permissions: hr });
    const hana = await addMember(db, alice.tenantId, "hana", key);
    await expect(updateMember(db, hana, { id: emma.membershipId, role: "ceo" })).rejects.toMatchObject({ status: 403 });
    await expect(updateMember(db, hana, { id: alice.membershipId, status: "suspended" })).rejects.toMatchObject({ status: 403 });
    expect(() => saveRole(db, hana, { name: "Sneaky", permissions: perms("super_admin") })).toThrow(/more access/);
    await expect(saveRole(db, hana, { key: "ceo", name: "CEO", permissions: perms("employee") })).rejects.toMatchObject({ status: 403 });
    await expect(saveRole(db, hana, { key, name: "HR", permissions: hr })).rejects.toMatchObject({ status: 403 });
    await updateMember(db, hana, { id: emma.membershipId, jobTitle: "Agent" });
  });
  it("nobody changes their own access", async () => {
    await expect(updateMember(db, alice, { id: alice.membershipId, role: "employee" })).rejects.toMatchObject({ status: 403 });
    await expect(updateMember(db, alice, { id: alice.membershipId, orgUnitId: ops })).rejects.toMatchObject({ status: 403 });
  });
  it("cannot touch another company", async () => {
    await expect(updateMember(db, other, { id: emma.membershipId, role: "ceo" })).rejects.toMatchObject({ status: 404 });
    await expect(saveUnit(db, other, { id: ops, name: "Mine", type: "team", parentId: root })).rejects.toMatchObject({ status: 400 });
    await expect(deleteUnit(db, other, ops)).rejects.toMatchObject({ status: 404 });
    expect((await listAudit(db, other, {})).entries.every((e) => !JSON.stringify(e).includes("emma"))).toBe(true);
  });
  it("two administrators demoting each other at once cannot leave none", async () => {
    const results = await Promise.allSettled([updateMember(db, alice, { id: bob.membershipId, role: "employee" }), updateMember(db, bob, { id: alice.membershipId, role: "employee" })]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const winner = results[0].status === "fulfilled" ? alice : bob, loser = winner === alice ? bob : alice;
    await updateMember(db, winner, { id: loser.membershipId, role: "super_admin" });
    alice = await again(alice); bob = await again(bob);
  });
  it("refuses roles that can change what they cannot see", () => {
    const p = perms("employee");
    p.resources.finance = { read: "none", write: "all" };
    expect(permissionSchema.safeParse(p).success).toBe(false);
    for (const role of defaultRoles) expect(permissionSchema.safeParse(role.permissions).success, role.key).toBe(true);
  });
});

describe("organisation structure", () => {
  it("renaming a department keeps its people's access to its records", async () => {
    const head = await addMember(db, alice.tenantId, "hugo", "head_of_department", "Operations");
    await saveRecord(db, alice, "projects", { id: "p1", name: "Dialler", department: "Operations" });
    await saveUnit(db, alice, { id: ops, name: "Contact Centre", type: "department", parentId: root });
    const [record] = await listRecords(db, await again(head), ["projects"]);
    expect(record.data.department).toBe("Contact Centre");
  });
  it("lets managers of a parent unit see records of units below it", async () => {
    const { id } = await saveUnit(db, alice, { name: "Night Shift", type: "team", parentId: ops });
    await saveRecord(db, alice, "projects", { id: "p2", name: "Night", department: "Night Shift" });
    const hugo = await resolveActor(db, { id: "hugo" }, alice.tenantId);
    expect((await listRecords(db, hugo, ["projects"])).map((r) => r.id).sort()).toEqual(["p1", "p2"]);
    await expect(saveUnit(db, alice, { id: ops, name: "Contact Centre", type: "department", parentId: id })).rejects.toThrow(/inside itself/);
    await expect(deleteUnit(db, alice, id)).rejects.toMatchObject({ status: 409 });
    await deleteRecord(db, alice, "projects", "p2");
    await deleteUnit(db, alice, id);
  });
  it("refuses duplicate names and deleting the organisation", async () => {
    await expect(saveUnit(db, alice, { name: "contact centre", type: "team", parentId: root })).rejects.toMatchObject({ status: 409 });
    await expect(deleteUnit(db, alice, root)).rejects.toMatchObject({ status: 400 });
  });
  it("prevents management loops and reassigns reports when a manager leaves", async () => {
    const mia = await addMember(db, alice.tenantId, "mia", "employee");
    await updateMember(db, alice, { id: mia.membershipId, managerId: alice.membershipId });
    await updateMember(db, alice, { id: emma.membershipId, managerId: mia.membershipId });
    await expect(updateMember(db, alice, { id: mia.membershipId, managerId: emma.membershipId })).rejects.toThrow(/own manager/);
    await updateMember(db, alice, { id: mia.membershipId, status: "removed" });
    expect((await admin(alice)).members.find((m) => m.id === emma.membershipId)?.managerId).toBe(alice.membershipId);
    await expect(again(mia)).rejects.toMatchObject({ status: 403 });
  });
  it("keeps roles that have been used", async () => {
    const hr = (await admin(alice)).roles.find((r) => r.key.startsWith("custom_"))!;
    await expect(deleteRole(db, alice, hr.key)).rejects.toMatchObject({ status: 409 });
    const { key } = await saveRole(db, alice, { name: "Unused", permissions: perms("employee") });
    await deleteRole(db, alice, key);
  });
  it("will not let an administrator require two-step sign-in and lock themselves out", () => {
    expect(() => updateTenant(db, alice, { name: "Alpha", currency: "ZMW", timezone: "Africa/Lusaka", requireMfa: true, emailDetails: false }, false)).toThrow(/yourself first/);
    expect(() => updateTenant(db, alice, { name: "Alpha", currency: "ZMW", timezone: "Mars/Base", requireMfa: false, emailDetails: false }, true)).toThrow(/time zone/);
  });
});

describe("audit screen", () => {
  it("shows who changed which field, newest first, in pages", async () => {
    await saveRecord(db, alice, "actions", { id: "x", title: "Call bank", status: "Open" });
    await saveRecord(db, bob, "actions", { id: "x", title: "Call bank", status: "Completed" });
    await deleteRecord(db, bob, "actions", "x");
    const { entries, next } = await listAudit(db, alice, { kind: "record:actions", limit: 2 });
    expect(entries.map((e) => [e.action, e.actor, e.label])).toEqual([["delete", "bob", "Call bank"], ["update", "bob", "Call bank"]]);
    expect(entries[1].changes).toEqual([{ field: "status", from: "Open", to: "Completed" }, { field: "workflow", from: "draft", to: "verified_closed" }]);
    expect((await listAudit(db, alice, { kind: "record:actions", limit: 2, before: next! })).entries.map((e) => e.action)).toEqual(["insert"]);
  });
  it("shows names instead of ids, even for a deleted department", async () => {
    const { id } = await saveUnit(db, alice, { name: "Pop-up", type: "team", parentId: root });
    await updateMember(db, alice, { id: emma.membershipId, orgUnitId: id });
    await updateMember(db, alice, { id: emma.membershipId, orgUnitId: ops });
    await deleteUnit(db, alice, id);
    const [last] = (await listAudit(db, alice, { kind: "membership" })).entries;
    expect(last.changes).toEqual([{ field: "org_unit_id", from: "Pop-up", to: "Contact Centre" }]);
  });
  it("gives staff names and emails only to people who manage members", async () => {
    const { key } = await saveRole(db, alice, { name: "Role keeper", permissions: { ...perms("employee"), capabilities: ["roles.manage"] } });
    const rita = await addMember(db, alice.tenantId, "rita", key);
    expect(await getAdmin(db, rita)).toMatchObject({ members: [], invitations: [] });
  });
  it("hides record types the reader may not see", async () => {
    const p = perms("auditor");
    p.resources.finance = { read: "none", write: "none" };
    const { key } = await saveRole(db, alice, { name: "Limited auditor", permissions: p });
    const lena = await addMember(db, alice.tenantId, "lena", key);
    await saveRecord(db, alice, "financeLedger", { id: "pay", category: "Director pay", budget: 1 });
    expect(JSON.stringify(await listAudit(db, alice, {}))).toContain("Director pay");
    expect(JSON.stringify(await listAudit(db, lena, {}))).not.toContain("Director pay");
    expect((await listAudit(db, lena, { kind: "record:financeLedger" })).entries).toEqual([]);
  });
});
