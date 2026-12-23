import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { savePolicy } from "@/server/admin";
import type { Database } from "@/server/db";
import { createDelegation, delegationSchema, handleRequest, listDelegations, listRequests, listWorkflows, requestSchema, revokeDelegation, saveWorkflow, workflowSchema } from "@/server/flow";
import { addDays, dateIn, policySchema } from "@/server/policy";
import { saveRecord } from "@/server/records";
import type { Actor } from "@/server/tenancy";
import { tick } from "@/server/worker";
import { addMember, company, testDb } from "./helpers";

let db: Database, admin: Actor, ceo: Actor, hugo: Actor, fay: Actor, emma: Actor, md: Actor, outsider: Actor, guest: Actor;
const now = dateIn("Africa/Lusaka", new Date());
const act = (who: Actor, input: object) => handleRequest(db, who, requestSchema.parse(input)) as Promise<{ id: string; ref: string }>;
const make = async (input: object, who = admin) => (await saveWorkflow(db, who, workflowSchema.parse({ currency: "ZMW", trigger: { kind: "request" }, ...input })) as { id: string }).id;
const seen = async (who: Actor, id: string) => (await listRequests(db, who, id)).requests[0];
const status = async (id: string) => (await db.query<{ status: string }>("select status from workflow_run where id = $1", [id]))[0].status;
const notes = async (who: Actor, kind: string) => (await db.query<{ title: string }>("select title from notification where membership_id = $1 and kind = $2", [who.membershipId, kind])).map((n) => n.title);
const lend = (who: Actor, to: Actor, extra: object = {}) => createDelegation(db, who, delegationSchema.parse({ toId: to.membershipId, startsOn: now, endsOn: addDays(now, 5), reason: "Annual leave", ...extra }));
const fields = [{ key: "item", label: "Item", type: "text", required: true }, { key: "cost", label: "Cost", type: "currency", required: true }];
let purchase: string;

beforeAll(async () => {
  vi.stubEnv("SMTP_URL", ""); vi.stubEnv("RESEND_API_KEY", "");
  db = await testDb();
  admin = await company(db, "Alpha", "alice");
  outsider = await company(db, "Beta", "zoe");
  ceo = await addMember(db, admin.tenantId, "carol", "ceo");
  md = await addMember(db, admin.tenantId, "mia", "managing_director");
  hugo = await addMember(db, admin.tenantId, "hugo", "head_of_department", "Operations");
  fay = await addMember(db, admin.tenantId, "fay", "head_of_department", "Finance");
  emma = await addMember(db, admin.tenantId, "emma", "employee", "Operations");
  guest = await addMember(db, admin.tenantId, "gail", "consultant");
  await savePolicy(db, admin, policySchema.parse({ digest: false, sendFrom: "00:00", executiveId: ceo.membershipId }));
  purchase = await make({ name: "Purchase", fields, amountField: "cost", steps: [
    { type: "approval", name: "Head", approvers: [{ kind: "head" }] },
    { type: "approval", name: "CEO", when: [{ field: "cost", op: "above", value: "5000" }], approvers: [{ kind: "member", id: ceo.membershipId }] },
    { type: "commitment", name: "Order", title: "Order [Item]", owner: { kind: "requester" }, days: 3 },
  ] });
});
afterAll(async () => { vi.unstubAllEnvs(); await db.close(); });
const ask = (who: Actor, cost: number) => act(who, { action: "start", workflowId: purchase, data: { item: "Headsets", cost } });

describe("requests and approvals", () => {
  it("asks the right people, skips steps that do not apply, and creates the work", async () => {
    const { id, ref } = await ask(emma, 200);
    expect(ref).toBe("APR-0001"); expect((await seen(hugo, id)).myTurn).toBe(true);
    for (const who of [fay, outsider, guest]) { expect(await seen(who, id)).toBeUndefined(); await expect(act(who, { action: "approve", id })).rejects.toMatchObject({ status: 404 }); }
    await expect(act(emma, { action: "approve", id })).rejects.toMatchObject({ code: "self_approval" });
    await expect(act(admin, { action: "approve", id })).rejects.toMatchObject({ status: 403 });
    await act(hugo, { action: "approve", id });
    expect(await status(id)).toBe("approved");
    expect(await db.query("select 1 from record where collection = 'actions' and data->>'title' = 'Order Headsets' and owner_id = $1", [emma.membershipId])).toHaveLength(1);
    await expect(act(hugo, { action: "approve", id })).rejects.toMatchObject({ code: "wrong_state" });
  });
  it("sends a head's own request above them, never to themselves", async () => {
    const { id } = await ask(hugo, 100);
    expect((await seen(hugo, id)).myTurn).toBe(false); expect((await seen(ceo, id)).myTurn).toBe(true);
    await act(ceo, { action: "approve", id }); expect(await status(id)).toBe("approved");
  });
  it("needs every approval again after a change", async () => {
    const { id } = await ask(emma, 9000);
    await act(hugo, { action: "approve", id });
    await expect(act(ceo, { action: "return", id })).rejects.toMatchObject({ status: 400 });
    await act(ceo, { action: "return", id, note: "Get a second quote" });
    await expect(act(hugo, { action: "resubmit", id, data: { item: "X", cost: 1 } })).rejects.toMatchObject({ status: 403 });
    await act(emma, { action: "resubmit", id, data: { item: "Headsets", cost: 8000 } });
    expect([(await seen(hugo, id)).myTurn, (await seen(ceo, id)).myTurn]).toEqual([true, false]);
    await act(hugo, { action: "approve", id }); await act(ceo, { action: "reject", id, note: "No budget" });
    expect(await status(id)).toBe("rejected"); expect(await notes(emma, "request_rejected")).toHaveLength(1);
  });
  it("needs two different people for a joint approval, and one for either-or", async () => {
    const both = await make({ name: "Joint", fields, steps: [{ type: "approval", name: "Both", approvers: [{ kind: "member", id: fay.membershipId }, { kind: "member", id: ceo.membershipId }] }] });
    const { id } = await act(emma, { action: "start", workflowId: both, data: { item: "A", cost: 1 } });
    await lend(fay, ceo, { workflowIds: [both] });
    await act(ceo, { action: "approve", id }); expect(await status(id)).toBe("open");
    await expect(act(ceo, { action: "approve", id })).rejects.toMatchObject({ status: 403 });
    await act(fay, { action: "approve", id }); expect(await status(id)).toBe("approved");
    const either = await make({ name: "Either", fields, steps: [{ type: "approval", name: "One", mode: "any", approvers: [{ kind: "member", id: fay.membershipId }, { kind: "member", id: hugo.membershipId }] }] });
    const next = await act(emma, { action: "start", workflowId: either, data: { item: "A", cost: 1 } });
    await act(hugo, { action: "approve", id: next.id }); expect(await status(next.id)).toBe("approved");
  });
  it("stops and asks for help when nobody can approve", async () => {
    const lost = await make({ name: "Lost", fields, steps: [{ type: "approval", name: "Board", approvers: [{ kind: "role", id: "board_member" }] }] });
    const { id } = await act(emma, { action: "start", workflowId: lost, data: { item: "A", cost: 1 } });
    expect(await status(id)).toBe("needs_attention"); expect(await notes(admin, "workflow_problem")).toHaveLength(1);
    await expect(act(emma, { action: "retry", id })).rejects.toMatchObject({ status: 403 });
    const board = await addMember(db, admin.tenantId, "bella", "board_member");
    await act(admin, { action: "retry", id }); expect((await seen(board, id)).myTurn).toBe(true);
  });
  it("limits who can build and start workflows", async () => {
    await expect(async () => make({ name: "X", fields, steps: [{ type: "notify", name: "n", people: [{ kind: "requester" }], message: "hi" }] }, hugo)).rejects.toMatchObject({ status: 403 });
    await expect(act(guest, { action: "start", workflowId: purchase, data: { item: "A", cost: 1 } })).rejects.toMatchObject({ status: 404 });
    await expect(act(outsider, { action: "start", workflowId: purchase, data: { item: "A", cost: 1 } })).rejects.toMatchObject({ status: 404 });
    await expect(ask(emma, Number.NaN)).rejects.toMatchObject({ status: 400 });
    expect((await listWorkflows(db, emma) as Array<{ steps: unknown }>).every((w) => w.steps === null)).toBe(true); expect(await listWorkflows(db, guest)).toEqual([]);
  });
});

describe("Scenario H: delegation with limits and an end date", () => {
  it("passes on only what was delegated, records it, and ends by itself", async () => {
    const early = await ask(emma, 6000); await act(hugo, { action: "approve", id: early.id });
    expect(await seen(fay, early.id)).toBeUndefined();
    const { id: lent } = await lend(ceo, fay, { workflowIds: [purchase], limitAmount: 10000, currency: "ZMW" });
    await tick(db); await tick(db);
    expect(await notes(fay, "approval_request")).toContain("Approval needed on someone's behalf: Purchase");
    expect(await seen(fay, early.id)).toMatchObject({ myTurn: true, onBehalfOf: "carol" });
    await act(fay, { action: "approve", id: early.id });
    expect((await listRequests(db, ceo, early.id)).history).toContainEqual(expect.objectContaining({ kind: "approved", actor: "fay", detail: expect.objectContaining({ for: ceo.membershipId, delegation: lent }) }));
    expect(await db.query("select 1 from audit_log where entity = 'approval' and after->>'delegation_id' = $1", [lent])).toHaveLength(1);
    const big = await ask(emma, 10001); await act(hugo, { action: "approve", id: big.id });
    await expect(act(fay, { action: "approve", id: big.id })).rejects.toMatchObject({ status: 404 });
    const last = await ask(emma, 7000); await act(hugo, { action: "approve", id: last.id }); expect((await seen(fay, last.id)).myTurn).toBe(true);
    await db.query("update delegation set starts_on = $2, ends_on = $3 where id = $1", [lent, addDays(now, -9), addDays(now, -1)]);
    expect(await seen(fay, last.id)).toBeUndefined(); await expect(act(fay, { action: "approve", id: last.id })).rejects.toMatchObject({ status: 404 });
    expect((await listDelegations(db, ceo) as Array<{ id: string; status: string; decisions: number }>).find((d) => d.id === lent)).toMatchObject({ status: "expired", decisions: 1 });
    await act(ceo, { action: "approve", id: last.id });
  });
  it("cannot be used by the requester, passed on, or created for someone else", async () => {
    const { id: a } = await lend(ceo, md), { id: b } = await lend(md, fay);
    const r = await ask(md, 9000);
    expect((await seen(ceo, r.id)).myTurn).toBe(true); await expect(act(md, { action: "approve", id: r.id })).rejects.toMatchObject({ code: "self_approval" });
    await expect(act(fay, { action: "approve", id: r.id })).rejects.toMatchObject({ status: 404 });
    await expect(revokeDelegation(db, fay, a)).rejects.toMatchObject({ status: 404 }); await revokeDelegation(db, ceo, a); await revokeDelegation(db, md, b);
    await expect(lend(ceo, guest)).rejects.toMatchObject({ status: 400 }); await expect(lend(ceo, outsider)).rejects.toMatchObject({ status: 400 }); await expect(lend(ceo, ceo)).rejects.toMatchObject({ status: 400 });
    await expect(lend(ceo, fay, { endsOn: addDays(now, 900) })).rejects.toMatchObject({ status: 400 });
  });
});

describe("automatic workflows", () => {
  it("collects an overdue invoice once, and escalates a late approval once", async () => {
    await saveRecord(db, ceo, "receivables", { id: "late", account: "Acme", amount: 90000, dueDate: addDays(now, -40), owner: "fay", status: "Overdue" });
    await saveRecord(db, ceo, "receivables", { id: "small", account: "Bolt", amount: 10, dueDate: addDays(now, -40), owner: "fay", status: "Overdue" });
    await saveRecord(db, ceo, "receivables", { id: "new", account: "Cole", amount: 90000, dueDate: addDays(now, -5), owner: "fay", status: "Overdue" });
    const definition = { name: "Collections", amountField: "amount", trigger: { kind: "record", collection: "receivables", when: [{ field: "amount", op: "above", value: "50000" }], daysPast: { field: "dueDate", days: 30 } },
      steps: [{ type: "commitment", name: "Collect", title: "Collect [amount] from [account]", owner: { kind: "field", id: "owner" } }, { type: "notify", name: "Tell", people: [{ kind: "member", id: hugo.membershipId }], message: "[account] is overdue" }, { type: "approval", name: "Decide", approvers: [{ kind: "member", id: fay.membershipId }], hours: 1, escalateTo: { kind: "executive" } }] };
    expect(await saveWorkflow(db, ceo, workflowSchema.parse({ currency: "ZMW", ...definition }), true)).toMatchObject({ matching: 1 });
    await make(definition, ceo);
    await tick(db); await tick(db);
    expect(await db.query("select 1 from record where data->>'title' = 'Collect 90000 from Acme' and owner_id = $1", [fay.membershipId])).toHaveLength(1);
    expect(await notes(hugo, "workflow_note")).toEqual(["Acme is overdue"]);
    const later = new Date(Date.now() + 10 * 864e5); await tick(db, later); await tick(db, later);
    expect((await notes(ceo, "approval_late")).filter((t) => t.includes("Collections"))).toHaveLength(1); expect((await notes(fay, "approval_late")).filter((t) => t.includes("Collections"))).toHaveLength(1);
  });
});
