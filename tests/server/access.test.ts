import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { getAdmin, linkDepartment, listAudit, resetTwoStep, saveUnit, updateMember } from "@/server/admin";
import type { Database } from "@/server/db";
import { handleRequest, listRequests, listWorkflows, requestSchema, saveWorkflow, workflowSchema } from "@/server/flow";
import { kpiSchema, listKpis, saveKpi } from "@/server/kpis";
import { createOrganisation, invite } from "@/server/onboarding";
import { listRecords, saveMany, saveRecord } from "@/server/records";
import { Actor, resolveActor } from "@/server/tenancy";
import { addMember, addUser, company, testDb } from "./helpers";

let db: Database, admin: Actor, it_: Actor, ceo: Actor, hugo: Actor, fay: Actor, emma: Actor, md: Actor, outsider: Actor;
const again = (a: Actor) => resolveActor(db, { id: a.userId }, a.tenantId);
const units = async () => (await getAdmin(db, admin)).units as Array<{ id: string; name: string; type: string }>;
const unit = async (name: string) => (await units()).find((u) => u.name === name)!.id;
const titles = async (who: Actor) => (await listRecords(db, await again(who), ["projects"])).map((r) => r.data.name).sort();
const notes = (who: Actor, kind: string) => db.query<{ title: string }>("select title from notification where membership_id = $1 and kind = $2 order by created_at", [who.membershipId, kind]);

beforeAll(async () => {
  vi.stubEnv("SMTP_URL", ""); vi.stubEnv("RESEND_API_KEY", ""); vi.stubEnv("TITAN_SETUP_CODE", "test-setup-code");
  db = await testDb();
  admin = await company(db, "Alpha", "alice"); outsider = await company(db, "Beta", "zoe");
  ceo = await addMember(db, admin.tenantId, "carol", "ceo"); md = await addMember(db, admin.tenantId, "mia", "managing_director");
  hugo = await addMember(db, admin.tenantId, "hugo", "head_of_department", "Operations"); fay = await addMember(db, admin.tenantId, "fay", "head_of_department", "Finance");
  emma = await addMember(db, admin.tenantId, "emma", "employee", "Operations"); it_ = await addMember(db, admin.tenantId, "ivan", "it_admin");
});
afterAll(async () => { vi.unstubAllEnvs(); await db.close(); });

describe("department names", () => {
  it("files any spelling under the real department, so its head can see it", async () => {
    const saved = await saveRecord(db, ceo, "projects", { name: "Fibre", department: "  operations " }); expect(saved.data.department).toBe("Operations");
    await saveRecord(db, hugo, "projects", { name: "Racks", department: "OPERATIONS" });
    expect(await titles(hugo)).toEqual(["Fibre", "Racks"]); expect(await titles(fay)).toEqual([]);
    await saveKpi(db, hugo, kpiSchema.parse({ name: "Uptime", unit: "%", frequency: "monthly", direction: "higher", target: 99, amber: 95, department: "operations" })); expect((await listKpis(db, hugo)).map((k) => k.department)).toEqual(["Operations"]);
  });
  it("lists names it cannot match, and one choice fixes old and new records", async () => {
    await saveMany(db, ceo, [{ collection: "projects", data: { name: "Generators", department: "Ops" } }, { collection: "decisions", data: { title: "Hire", businessArea: "ops" } }]);
    expect(await titles(hugo)).not.toContain("Generators"); expect((await getAdmin(db, admin)).unmatched).toEqual(expect.arrayContaining([{ name: "Ops", count: 1 }, { name: "ops", count: 1 }]));
    for (const who of [hugo, it_, ceo]) expect(() => linkDepartment(db, who, { name: "Ops", unitId: "x" })).toThrow(/permission/);
    await linkDepartment(db, admin, { name: "Ops", unitId: await unit("Operations") });
    expect((await getAdmin(db, admin)).unmatched).toEqual([]); expect(await titles(hugo)).toContain("Generators"); expect((await listRecords(db, hugo, ["decisions"]))[0].data.businessArea).toBe("Operations");
    await saveRecord(db, hugo, "projects", { name: "Batteries", department: "OPS" }); expect(await titles(hugo)).toContain("Batteries");
  });
  it("does not let anyone reach another department through a spelling or a short name", async () => {
    for (const name of ["ops", " OPERATIONS", "Operations"]) await expect(saveRecord(db, fay, "projects", { name: "Sneaky", department: name })).rejects.toMatchObject({ status: 403 });
    await expect(linkDepartment(db, admin, { name: "finance", unitId: await unit("Operations") })).rejects.toMatchObject({ status: 409 });
    expect((await saveRecord(db, outsider, "projects", { name: "Theirs", department: "Ops" })).data.department).toBe("Ops");
  });
  it("keeps the old name working after a rename, until a real department takes it", async () => {
    const id = await unit("Operations"), root = (await units()).find((u) => u.type === "group")!.id;
    await saveUnit(db, admin, { id, name: "Service Delivery", type: "department", parentId: root });
    await saveRecord(db, ceo, "projects", { name: "Cooling", department: "Operations" }); expect(await titles(hugo)).toEqual(["Batteries", "Cooling", "Fibre", "Generators", "Racks"]);
    await saveRecord(db, ceo, "projects", { name: "Vans", department: "fleet" }); await saveUnit(db, admin, { name: "Fleet", type: "department", parentId: root });
    expect((await getAdmin(db, admin)).unmatched).toEqual([]);
    await saveUnit(db, admin, { name: "Operations", type: "department", parentId: root }); expect((await saveRecord(db, ceo, "projects", { name: "New site", department: "operations" })).data.department).toBe("Operations"); expect(await titles(hugo)).not.toContain("New site");
  });
});

describe("IT Administrator", () => {
  it("sees no business data, here or in the audit log", async () => {
    await saveRecord(db, ceo, "receivables", { account: "Acme", amount: 9000 });
    expect((await listRecords(db, it_)).filter((r) => r.collection !== "users")).toEqual([]); expect(await listKpis(db, it_)).toEqual([]);
    expect(JSON.stringify(await listAudit(db, it_, { limit: 500 }))).not.toMatch(/Acme|Generators|Uptime/);
  });
  it("can give ordinary roles, and the Super Administrator is told", async () => {
    await invite(db, it_, { name: "Nina", email: "nina@example.test", role: "head_of_department", orgUnitId: await unit("Finance") }); await updateMember(db, it_, { id: emma.membershipId, role: "team_leader" });
    expect((await notes(admin, "access_given")).map((n) => n.title)).toEqual(["ivan invited Nina as Head of Department", "ivan made emma Team Leader"]);
    await invite(db, admin, { name: "Omar", email: "omar@example.test", role: "ceo" }); expect(await notes(admin, "access_given")).toHaveLength(2);
    await invite(db, it_, { name: "Ike", email: "ike@example.test", role: "it_admin" }); expect((await notes(admin, "access_given")).at(-1)!.title).toBe("ivan invited Ike as IT Administrator");
  });
  it("cannot give senior roles, touch senior people, change itself or place people at the top", async () => {
    const root = (await units()).find((u) => u.type === "group")!.id, no = { status: 403 };
    for (const role of ["super_admin", "ceo", "executive", "board_member", "auditor"]) await expect(invite(db, it_, { name: role, email: `${role}@example.test`, role }), role).rejects.toMatchObject(no);
    await expect(invite(db, it_, { name: "Top", email: "top@example.test", role: "head_of_department", orgUnitId: root })).rejects.toMatchObject(no);
    await expect(updateMember(db, it_, { id: hugo.membershipId, orgUnitId: root })).rejects.toMatchObject(no); await expect(updateMember(db, it_, { id: emma.membershipId, role: "ceo" })).rejects.toMatchObject(no);
    await expect(updateMember(db, it_, { id: ceo.membershipId, status: "suspended" })).rejects.toMatchObject(no); await expect(updateMember(db, it_, { id: it_.membershipId, role: "head_of_department" })).rejects.toMatchObject(no);
    await expect(resetTwoStep(db, it_, ceo.membershipId)).rejects.toMatchObject(no);
  });
});

describe("requests", () => {
  const form = (name: string, extra: object = {}) => workflowSchema.parse({ name, currency: "ZMW", trigger: { kind: "request" }, fields: [{ key: "item", label: "Item", type: "text", required: true }], steps: [{ type: "approval", name: "CEO", approvers: [{ kind: "member", id: ceo.membershipId }] }], ...extra });
  it("shows a workflow manager only the requests of their own workflows", async () => {
    const mine = (await saveWorkflow(db, md, form("Travel"))) as { id: string }, other = (await saveWorkflow(db, admin, form("Pay review"))) as { id: string };
    const ask = async (workflowId: string, item: string) => (await handleRequest(db, emma, requestSchema.parse({ action: "start", workflowId, data: { item } }))) as { id: string };
    await ask(mine.id, "Flight"); const secret = await ask(other.id, "Raise"), names = async (who: Actor) => (await listRequests(db, who)).requests.map((r) => r.name).sort();
    expect(await names(md)).toEqual(["Travel"]); expect(await names(ceo)).toEqual(["Pay review", "Travel"]); expect(await names(admin)).toEqual(["Pay review", "Travel"]);
    await expect(handleRequest(db, md, requestSchema.parse({ action: "cancel", id: secret.id }))).rejects.toMatchObject({ status: 404 });
    // Saving a workflow makes you its owner, so that must not be a way in.
    const seen = ((await listWorkflows(db, md)) as Array<{ id: string; canEdit: boolean; version: number; runs: number | null }>).find((w) => w.id === other.id)!; expect(seen).toMatchObject({ canEdit: false, runs: null });
    await expect(saveWorkflow(db, md, { ...form("Pay review"), id: other.id, version: seen.version })).rejects.toMatchObject({ status: 403 }); expect(await names(md)).toEqual(["Travel"]);
  });
});

describe("two-step sign-in", () => {
  it("is required from the start when an organisation asks for it", async () => {
    const made = await createOrganisation(db, { setupCode: "test-setup-code", organisation: "Gamma", name: "Gina", email: "gina@example.test", password: "correct horse battery", requireMfa: true });
    const [{ user_id: id }] = await db.query<{ user_id: string }>("select user_id from membership where tenant_id = $1", [made.tenantId]);
    await expect(resolveActor(db, { id, twoFactorEnabled: false }, made.tenantId)).rejects.toMatchObject({ code: "mfa_required" }); expect((await resolveActor(db, { id, twoFactorEnabled: true }, made.tenantId)).name).toBe("Gina");
  });
  it("can be reset by an administrator, which signs the person out and is recorded", async () => {
    const on = (id: string) => Promise.all([db.query("update auth_user set two_factor_enabled = true where id = $1", [id]), db.query("insert into auth_two_factor(id, secret, backup_codes, user_id) values ($1, 's', 'c', $1)", [id]), db.query("insert into auth_session(id, expires_at, token, user_id) values ($1, now() + interval '1 day', $1, $1)", [id])]);
    await on(emma.userId); await resetTwoStep(db, it_, emma.membershipId);
    expect(await db.query("select 1 from auth_two_factor where user_id = $1 union all select 1 from auth_session where user_id = $1", [emma.userId])).toEqual([]); expect(await db.query("select two_factor_enabled as on from auth_user where id = $1", [emma.userId])).toEqual([{ on: false }]);
    expect((await notes(emma, "two_step_reset"))[0].title).toBe("ivan reset your two-step verification"); expect((await notes(admin, "access_given")).at(-1)!.title).toContain("reset two-step verification for emma"); expect(JSON.stringify(await listAudit(db, admin, { limit: 20 }))).toContain("two_step_verification");
    for (const [who, id] of [[hugo, emma.membershipId], [it_, it_.membershipId]] as const) await expect(async () => resetTwoStep(db, who, id)).rejects.toMatchObject({ status: 403 });
    await expect(resetTwoStep(db, admin, outsider.membershipId)).rejects.toMatchObject({ status: 404 });
    await addUser(db, "shared"); for (const t of [admin.tenantId, outsider.tenantId]) await db.query("insert into membership(tenant_id, user_id, display_name, email, role_key) values ($1, 'shared', 'Sam', 'sam@example.test', 'employee')", [t]);
    await on("shared"); const [{ id }] = await db.query<{ id: string }>("select id from membership where user_id = 'shared' and tenant_id = $1", [admin.tenantId]); await expect(resetTwoStep(db, admin, id)).rejects.toMatchObject({ code: "shared_account" }); expect(await db.query("select 1 from auth_two_factor where user_id = 'shared'")).toHaveLength(1);
  });
});
