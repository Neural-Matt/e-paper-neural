import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { listAudit, savePolicy } from "@/server/admin";
import { actionSchema, actOnCommitment, commitmentHistory, createCommitments, createSchema, listCommitments } from "@/server/commitments";
import type { Database } from "@/server/db";
import { actOnFlag, flagActionSchema, flagHistory, listFlags, raiseFlag, raiseSchema } from "@/server/flags";
import { policySchema } from "@/server/policy";
import { deleteRecord, listRecords, saveRecord } from "@/server/records";
import type { Actor } from "@/server/tenancy";
import { tick } from "@/server/worker";
import { addMember, company, testDb } from "./helpers";

let db: Database, admin: Actor, ceo: Actor, head: Actor, boss: Actor, emma: Actor, peer: Actor, outsider: Actor;
type Row = Record<string, unknown> & { id: string; ref: string; state: string; data: Record<string, unknown> };
const make = async (who: Actor, owner: Actor, extra: object = {}) => (await createCommitments(db, who, createSchema.parse({ title: "Fix the dialler", owners: [owner.membershipId], dueDate: "2027-01-08", ...extra }))).created[0].id;
const act = (who: Actor, id: string, action: string, extra: object = {}) => actOnCommitment(db, who, actionSchema.parse({ id, action, ...extra }));
const get = async (who: Actor, id: string) => ((await listCommitments(db, who)) as Row[]).find((c) => c.id === id);
const raise = (who: Actor, extra: object = {}) => raiseFlag(db, who, raiseSchema.parse({ category: "Operational Failure", severity: "P1", title: "Phones are down", ...extra }));
const flag = (who: Actor, id: string, action: string, extra: object = {}) => actOnFlag(db, who, flagActionSchema.parse({ id, action, ...extra }));
type FlagRow = Record<string, unknown> & { id: string };
const flags = async (who: Actor) => (await listFlags(db, who)) as FlagRow[];
const notes = (who: Actor) => db.query<{ kind: string; title: string; critical: boolean }>("select kind, title, critical from notification where membership_id = $1 order by created_at", [who.membershipId]);
const quiet = policySchema.parse({ digest: false });

beforeAll(async () => {
  vi.stubEnv("SMTP_URL", ""); vi.stubEnv("RESEND_API_KEY", "");
  db = await testDb();
  admin = await company(db, "Alpha", "alice");
  outsider = await company(db, "Beta", "zoe");
  ceo = await addMember(db, admin.tenantId, "carol", "ceo");
  head = await addMember(db, admin.tenantId, "hugo", "head_of_department", "Operations");
  boss = await addMember(db, admin.tenantId, "bea", "team_leader", "Operations");
  emma = await addMember(db, admin.tenantId, "emma", "employee", "Operations");
  peer = await addMember(db, admin.tenantId, "pete", "employee", "Operations");
  await db.query("update membership set manager_id = $1 where id = $2", [boss.membershipId, emma.membershipId]);
  await savePolicy(db, admin, { ...quiet, executiveId: ceo.membershipId });
});
afterAll(async () => { vi.unstubAllEnvs(); await db.close(); });

describe("commitments", () => {
  it("runs from assignment to verified closure, and nobody verifies their own work", async () => {
    const id = await make(boss, emma, { criteria: "Calls connect within 5 seconds", evidenceRequired: true });
    expect(await get(emma, id)).toMatchObject({ state: "awaiting_acknowledgement", ref: "TB-0001" });
    expect((await notes(emma)).map((n) => n.kind)).toContain("assigned");
    await act(emma, id, "accept");
    await act(emma, id, "progress", { state: "on_track", progress: 40 });
    await expect(act(emma, id, "submit")).rejects.toMatchObject({ code: "evidence_required" });
    await act(emma, id, "details", { details: { evidence: [{ label: "Report", url: "https://example.test/r" }] } });
    await act(emma, id, "submit");
    expect((await get(emma, id))?.state).toBe("pending_review");
    await expect(act(emma, id, "verify")).rejects.toMatchObject({ status: 403 });
    await act(boss, id, "return", { reason: "Test it at peak time" });
    expect((await get(emma, id))?.state).toBe("reopened");
    await act(emma, id, "submit");
    await act(boss, id, "verify");
    expect(await get(boss, id)).toMatchObject({ state: "verified_closed", data: { status: "Completed" } });
    expect(((await commitmentHistory(db, emma, id)) as Array<{ kind: string }>).map((e) => e.kind).reverse()).toEqual(["created", "accepted", "progress", "edited", "submitted", "returned", "submitted", "verified"]);
  });
  it("needs a reason to move an agreed deadline, and keeps the original", async () => {
    const id = await make(boss, emma);
    await act(emma, id, "accept");
    const { data } = (await get(emma, id))!;
    await expect(saveRecord(db, emma, "actions", { ...data, dueDate: "2027-03-01" })).rejects.toMatchObject({ code: "reason_required" });
    expect(await act(emma, id, "deadline", { due: "2027-01-15", reason: "Waiting for parts" })).toEqual({ requested: true });
    expect((await get(emma, id))?.data.dueDate).toBe("2027-01-08");
    expect(() => actionSchema.parse({ id, action: "deadline", due: "2027-01-15", reason: "" })).toThrow();
    await act(boss, id, "deadline", { due: "2027-01-15", reason: "Agreed, parts are late" });
    expect(await get(boss, id)).toMatchObject({ originalDue: "2027-01-08", dueChanges: 1, data: { dueDate: "2027-01-15" } });
  });
  it("cannot be escaped or rewritten through the old screens", async () => {
    const id = await make(boss, emma, { criteria: "Agreed" });
    await expect(deleteRecord(db, emma, "actions", id)).rejects.toMatchObject({ status: 403 });
    const { data } = (await get(emma, id))!;
    await saveRecord(db, emma, "actions", { ...data, criteria: "Anything goes", status: "Completed", workflow: "verified_closed" });
    expect(await get(emma, id)).toMatchObject({ state: "pending_review", data: { criteria: "Agreed", status: "In Progress" } });
    await expect(act(emma, id, "details", { details: { criteria: "Easier" } })).rejects.toMatchObject({ status: 403 });
    await expect(act(emma, id, "cancel", { reason: "Do not want it" })).rejects.toMatchObject({ status: 403 });
  });
  it("stays hidden from colleagues and other companies, but visible to its assigner and approver", async () => {
    const id = await make(admin, emma, { approverId: peer.membershipId });
    expect(await get(peer, id)).toBeTruthy();
    const other = await make(admin, emma);
    expect(await get(peer, other)).toBeUndefined();
    await expect(act(peer, other, "accept")).rejects.toMatchObject({ status: 404 });
    await expect(act(outsider, other, "cancel", { reason: "Not mine" })).rejects.toMatchObject({ status: 404 });
    await expect(commitmentHistory(db, outsider, other)).rejects.toMatchObject({ status: 404 });
    await act(emma, id, "submit");
    await expect(act(admin, id, "verify")).rejects.toMatchObject({ status: 403 });
    await act(peer, id, "verify");
    expect((await listRecords(db, peer, ["actions"])).map((r) => r.id)).toContain(id);
  });
  it("respects dependencies and refuses circles", async () => {
    const first = await make(boss, emma), second = await make(boss, emma, { dependsOn: [first] });
    await expect(act(emma, second, "submit")).rejects.toMatchObject({ code: "dependency_open" });
    await expect(act(boss, first, "details", { details: { dependsOn: [second] } })).rejects.toThrow(/depend on each other/);
    await act(boss, first, "cancel", { reason: "Not needed" });
    await act(emma, second, "submit");
  });
  it("reassigns with a fresh confirmation, within reach only", async () => {
    const id = await make(boss, emma);
    await act(emma, id, "accept");
    await act(boss, id, "reassign", { owner: peer.membershipId, reason: "Emma is on leave" });
    expect(await get(boss, id)).toMatchObject({ state: "awaiting_acknowledgement", ownerId: peer.membershipId, acknowledgedAt: null });
    expect(await get(emma, id)).toBeUndefined();
    await expect(make(emma, peer)).rejects.toMatchObject({ status: 403 });
  });
});

describe("Scenario A: overdue escalation with nobody signed in", () => {
  it("follows the schedule, one message per person and stage", async () => {
    await db.query("update record set deleted_at = now()");
    const id = await make(boss, emma, { title: "Monthly report" });
    await act(emma, id, "accept");
    await db.query("delete from notification");
    const run = async (at: string) => { await tick(db, new Date(at)); await tick(db, new Date(at)); };
    const kinds = async (who: Actor) => (await notes(who)).map((n) => n.kind);
    await run("2027-01-05T06:00:00Z"); await run("2027-01-07T06:00:00Z"); await run("2027-01-08T06:00:00Z");
    expect(await kinds(emma)).toEqual(["due_3", "due_1", "due_0"]);
    await run("2027-01-11T06:00:00Z");
    expect(await kinds(boss)).toEqual(["overdue_1"]);
    expect(await kinds(head)).toEqual([]);
    await run("2027-01-13T06:00:00Z");
    expect(await kinds(head)).toEqual(["overdue_3"]);
    await run("2027-01-15T06:00:00Z");
    expect(await kinds(ceo)).toEqual(["overdue_5"]);
    expect(await kinds(emma)).toEqual(["due_3", "due_1", "due_0", "overdue_1", "overdue_3", "overdue_5"]);
    expect(((await commitmentHistory(db, boss, id)) as Array<{ kind: string }>).filter((e) => e.kind === "escalated")).toHaveLength(3);
  });
  it("keeps chasing when the status is changed but the work is late", async () => {
    const id = await make(boss, emma, { title: "Hidden delay" });
    await act(emma, id, "progress", { state: "on_track" });
    await db.query("delete from notification");
    await tick(db, new Date("2027-01-11T06:00:00Z"));
    expect((await notes(boss)).map((n) => n.title)).toEqual(expect.arrayContaining([expect.stringContaining("Hidden delay")]));
    const late = await make(boss, emma, { dueDate: "2026-01-05" });
    expect(await get(emma, late)).toMatchObject({ overdue: true, state: "awaiting_acknowledgement" });
  });
  it("escalates a critical miss at once, even at night and at the weekend", async () => {
    await db.query("update record set deleted_at = now()");
    await make(boss, emma, { title: "Payroll run", priority: "Critical", dueDate: "2027-01-09", dueTime: "20:00", escalateTo: head.membershipId });
    await db.query("delete from notification");
    await tick(db, new Date("2027-01-09T17:59:00Z"));
    expect((await notes(ceo)).length).toBe(0);
    await tick(db, new Date("2027-01-09T18:01:00Z"));
    for (const who of [boss, ceo, head]) expect(await notes(who)).toEqual([expect.objectContaining({ kind: "critical_missed", critical: true })]);
  });
  it("chases a missing confirmation after 24 hours, and a slow reviewer", async () => {
    await db.query("update record set deleted_at = now()");
    const id = await make(boss, emma, { dueDate: "2027-06-01" }), handed = await make(boss, emma, { dueDate: "2027-06-01" });
    await act(emma, handed, "submit");
    await db.query("delete from notification");
    const later = (h: number) => { const d = new Date(Date.now() + h * 3_600_000); d.setUTCHours(12); return d; };
    await tick(db, later(0)); expect(await notes(emma)).toEqual([]);
    await tick(db, later(48));
    expect((await notes(emma)).map((n) => n.kind)).toEqual(["ack_reminder"]);
    expect((await notes(boss)).map((n) => n.kind)).toEqual(["review_waiting"]);
    await act(emma, id, "accept");
  });
  it("follows changed settings", async () => {
    await db.query("update record set deleted_at = now()");
    await savePolicy(db, admin, policySchema.parse({ digest: false, executiveId: ceo.membershipId, holidays: ["2027-01-11"], overdue: [{ days: 1, notify: ["executive"] }] }));
    await make(boss, emma); await db.query("delete from notification");
    await tick(db, new Date("2027-01-11T06:00:00Z")); expect(await notes(ceo)).toEqual([]);
    await tick(db, new Date("2027-01-12T06:00:00Z")); expect((await notes(ceo)).map((n) => n.kind)).toEqual(["overdue_1"]);
    expect(await notes(boss)).toEqual([]);
  });
  it("creates repeating work once, without a backlog after an outage", async () => {
    await db.query("update record set deleted_at = now()");
    await make(boss, emma, { title: "Weekly backup check", recurrence: "weekly", dueDate: "2027-01-08" });
    const at = new Date("2027-02-03T06:00:00Z");
    await Promise.all([tick(db, at), tick(db, at)]); await tick(db, at);
    const all = (await listCommitments(db, boss)) as Row[];
    expect(all.filter((c) => c.data.title === "Weekly backup check").map((c) => c.data.dueDate).sort()).toEqual(["2027-01-08", "2027-02-05"]);
  });
  it("sends one digest a day, with counts and no titles", async () => {
    await savePolicy(db, admin, policySchema.parse({ executiveId: ceo.membershipId }));
    await db.query("delete from notification");
    const at = new Date("2027-02-04T06:00:00Z"); await tick(db, at); await tick(db, at);
    const mine = await db.query<{ body: string }>("select body from notification where kind = 'digest' and membership_id = $1", [emma.membershipId]);
    expect(mine).toHaveLength(1);
    expect(mine[0].body).toMatch(/overdue/);
    expect(mine[0].body).not.toMatch(/backup/);
    await savePolicy(db, admin, { ...quiet, executiveId: ceo.membershipId });
  });
});

describe("Scenario C: critical issue", () => {
  it("gets a reference, reaches the owner, and escalates when its deadlines pass", async () => {
    await db.query("delete from notification");
    const { id, ref } = await raise(emma, { department: "Operations" });
    expect(ref).toBe("ISS-0001");
    expect(await notes(head)).toEqual([{ kind: "flag_raised", title: "Issue raised: Phones are down", critical: true }]);
    await tick(db, new Date(Date.now() + 61 * 60_000)); await tick(db, new Date(Date.now() + 62 * 60_000));
    expect((await notes(ceo)).map((n) => n.kind)).toEqual(["flag_raised", "flag_ack_breach"]);
    await flag(head, id, "acknowledge");
    await tick(db, new Date(Date.now() + 25 * 3_600_000));
    expect((await notes(ceo)).map((n) => n.kind)).toContain("flag_resolve_breach");
    await flag(head, id, "resolve", { resolution: "Restarted the switch", root_cause: "Power supply" });
    await expect(flag(head, id, "close")).rejects.toMatchObject({ status: 403 });
    await flag(emma, id, "close");
    expect((await flags(emma))[0]).toMatchObject({ status: "closed", owner: "hugo" });
    await expect(flag(peer, id, "reopen", { reason: "Curious" })).rejects.toMatchObject({ status: 404 });
  });
  it("only links records the reporter can see", async () => {
    await saveRecord(db, admin, "financeLedger", { id: "pay", category: "Pay" });
    await expect(raise(emma, { relatedCollection: "financeLedger", relatedId: "pay" })).rejects.toMatchObject({ status: 404 });
  });
});

describe("Scenario J: confidential report", () => {
  let id: string;
  it("goes only to authorised people and never to those it names", async () => {
    await db.query("delete from notification");
    ({ id } = await raise(emma, { category: "Suspected Fraud or Misconduct", severity: "P2", title: "Hugo signs his own invoices", department: "Operations", implicated: [head.membershipId, admin.membershipId] }));
    expect(await flags(emma)).toEqual(expect.arrayContaining([expect.objectContaining({ id, confidential: true, owner: "carol" })]));
    expect((await flags(ceo)).some((f) => f.id === id)).toBe(true);
    // The named administrator holds every right and is still kept out.
    for (const who of [head, boss, peer, admin, outsider]) {
      expect((await flags(who)).some((f) => f.id === id), who.name).toBe(false);
      await expect(flagHistory(db, who, id)).rejects.toMatchObject({ status: 404 });
      await expect(flag(who, id, "acknowledge")).rejects.toMatchObject({ status: 404 });
    }
  });
  it("leaks nothing through notifications, escalation, digests or the audit log", async () => {
    await savePolicy(db, admin, policySchema.parse({ executiveId: ceo.membershipId }));
    await tick(db, new Date(Date.now() + 40 * 86_400_000));
    const everything = JSON.stringify(await db.query("select title, body, meta from notification"));
    expect(everything).not.toMatch(/invoices/);
    expect(await db.query("select 1 from notification where link like $1 and membership_id = any($2::text[])", [`%${id}%`, [head, boss, peer, admin].map((a) => a.membershipId)])).toEqual([]);
    const audit = JSON.stringify(await listAudit(db, admin, { kind: "flag" }));
    expect(audit).not.toMatch(/invoices|Fraud/);
    const raw = JSON.stringify(await db.query("select before, after, actor_id from audit_log where entity = 'flag' and entity_id = $1", [id]));
    expect(raw).not.toMatch(/invoices|Fraud/);
    for (const who of [emma, head, admin]) expect(raw).not.toContain(who.membershipId);
  });
  it("cannot be handed to someone it names, and refuses when nobody independent is left", async () => {
    await expect(flag(ceo, id, "assign", { ownerId: head.membershipId, reason: "Please look" })).rejects.toThrow(/named in the report/);
    await expect(raise(emma, { category: "Confidential Concern", implicated: [ceo.membershipId, admin.membershipId] })).rejects.toMatchObject({ code: "no_handler" });
  });
});
