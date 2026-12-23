import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { listAudit, savePolicy } from "@/server/admin";
import { changePack, clientPacks, contractSchema, listContracts, packSchema, periodSchema, saveContract, savePeriod } from "@/server/contracts";
import type { Database } from "@/server/db";
import { raiseFlag, raiseSchema } from "@/server/flags";
import { achievement, kpiSchema, lastFullPeriod, listKpis, listScorecards, periodOf, rate, readingSchema, recordReading, saveKpi, saveScorecard, scorecardSchema, validateReading } from "@/server/kpis";
import { addDays, dateIn, policySchema } from "@/server/policy";
import type { Actor } from "@/server/tenancy";
import { archiveTracker, createTracker, deleteRows, listTrackers, readTracker, rowHistory, saveRows, trackerSchema, updateTracker } from "@/server/trackers";
import { tick } from "@/server/worker";
import { addMember, company, testDb } from "./helpers";

let db: Database, admin: Actor, ceo: Actor, hugo: Actor, fay: Actor, emma: Actor, client: Actor, outsider: Actor;
const now = dateIn("Africa/Lusaka", new Date()), month = now.slice(0, 7), lastMonth = lastFullPeriod(now, "monthly").slice(0, 7);
const fields = [
  { key: "client", label: "Client", type: "text", required: true }, { key: "invoiced", label: "Invoiced", type: "currency" }, { key: "paid", label: "Paid", type: "currency" },
  { key: "stage", label: "Stage", type: "choice", options: ["Open", "Closed"] }, { key: "left", label: "Outstanding", type: "formula", formula: "[Invoiced] - [Paid]" },
];
const definition = (extra: object = {}) => trackerSchema.parse({ name: "Receivables", fields, ...extra });
const opened = async (who: Actor, id: string) => (await readTracker(db, who, id));
const kpi = (who: Actor, input: object) => saveKpi(db, who, kpiSchema.parse({ frequency: "monthly", direction: "higher", target: 100, amber: 80, ...input }));
const enter = (who: Actor, kpiId: string, value: number, date = `${lastMonth}-15`) => recordReading(db, who, readingSchema.parse({ kpiId, value, date }));
const period = (who: Actor, input: object) => savePeriod(db, who, periodSchema.parse(input));
const pack = (who: Actor, input: object) => changePack(db, who, packSchema.parse(input)) as Promise<{ id: string }>;

beforeAll(async () => {
  vi.stubEnv("SMTP_URL", ""); vi.stubEnv("RESEND_API_KEY", "");
  db = await testDb();
  admin = await company(db, "Alpha", "alice");
  outsider = await company(db, "Beta", "zoe");
  ceo = await addMember(db, admin.tenantId, "carol", "ceo");
  hugo = await addMember(db, admin.tenantId, "hugo", "head_of_department", "Operations");
  fay = await addMember(db, admin.tenantId, "fay", "head_of_department", "Finance");
  emma = await addMember(db, admin.tenantId, "emma", "employee", "Operations");
  client = await addMember(db, admin.tenantId, "cleo", "partner");
  await savePolicy(db, admin, policySchema.parse({ digest: false, sendFrom: "00:00" }));
});
afterAll(async () => { vi.unstubAllEnvs(); await db.close(); });

describe("Scenario E: an imported tracker feeds a live figure", () => {
  let id: string;
  it("imports rows, calculates, and refuses a file with problems without saving any of it", async () => {
    await expect(createTracker(db, ceo, definition({ name: "Bad" }), [{ client: "A", invoiced: "100" }, { client: "", invoiced: "lots" }])).rejects.toMatchObject({ code: "row_errors", problems: [{ row: 2, errors: [expect.stringContaining("Client"), expect.stringContaining("lots")] }] });
    expect(await listTrackers(db, ceo)).toHaveLength(0);
    ({ id } = await createTracker(db, ceo, definition({ keyField: "client" }), [{ client: "Acme", invoiced: "K 1,000", paid: 250, stage: "open" }, { client: "Bolt", invoiced: 400, paid: null }]));
    expect((await opened(ceo, id)).rows.map((r) => r.data)).toEqual([{ client: "Acme", invoiced: 1000, paid: 250, stage: "Open", left: 750 }, { client: "Bolt", invoiced: 400, paid: null, stage: null, left: null }]);
  });
  it("updates by key instead of duplicating, and records field history", async () => {
    expect(await saveRows(db, ceo, id, [{ data: { client: "acme", paid: 1000 } }, { data: { client: "Cole", invoiced: 50, paid: 0 } }])).toMatchObject({ created: 1, updated: 1 });
    const rows = (await opened(ceo, id)).rows;
    expect(rows).toHaveLength(3); expect(rows[0].data).toMatchObject({ invoiced: 1000, paid: 1000, left: 0 });
    expect((await rowHistory(db, ceo, id, rows[0].id))[0]).toMatchObject({ action: "changed", actor: "carol", changes: expect.arrayContaining([{ field: "Paid", from: 250, to: 1000 }]) });
    await expect(saveRows(db, ceo, id, [{ id: rows[0].id, version: 1, data: { paid: 1 } }])).rejects.toMatchObject({ code: "conflict" });
    // "Client" is required, but a file that only updates another column by key does not need the rest.
    await expect(saveRows(db, ceo, id, [{ data: { paid: 5 } }])).rejects.toMatchObject({ code: "row_errors" });
    await deleteRows(db, ceo, id, [rows[2].id]); expect((await opened(ceo, id)).rows).toHaveLength(2);
    await deleteRows(db, ceo, id, [rows[2].id], true); expect((await opened(ceo, id)).rows).toHaveLength(3);
  });
  it("feeds a KPI, and names the rows it could not use", async () => {
    const made = await kpi(ceo, { name: "Outstanding", direction: "lower", target: 100, amber: 500, trackerId: id, trackerMeasure: { measure: "sum", field: "left" } });
    await tick(db);
    const live = async () => (await listKpis(db, ceo)).find((k) => k.id === made.id)!;
    expect((await live()).now).toMatchObject({ value: 50, rating: "green", missing: false, period: `${month}-01` });
    expect((await live()).readings[0]).toMatchObject({ origin: "tracker", note: "1 row had no value and was left out." });
    await saveRows(db, ceo, id, [{ data: { client: "Bolt", paid: 0 } }]); await tick(db);
    expect((await live()).now).toMatchObject({ value: 450, rating: "amber" });
    await expect(enter(ceo, made.id, 1)).rejects.toMatchObject({ status: 400 });
  });
  it("keeps a tracker private until it is shared", async () => {
    for (const who of [admin, hugo, emma, client, outsider]) {
      await expect(opened(who, id)).rejects.toMatchObject({ status: 404 }); await expect(saveRows(db, who, id, [{ data: { client: "X" } }])).rejects.toMatchObject({ status: 404 });
      expect(await listTrackers(db, who)).toHaveLength(0);
    }
    expect((await listAudit(db, admin, {})).entries.filter((e) => e.entity.startsWith("tracker"))).toEqual([]);
    const share = async (extra: object) => updateTracker(db, ceo, id, definition({ keyField: "client", ...extra }), (await opened(ceo, id)).tracker.version);
    await share({ people: [{ id: emma.membershipId, level: "view" }] });
    expect((await opened(emma, id)).tracker.level).toBe("view");
    await expect(saveRows(db, emma, id, [{ data: { client: "X" } }])).rejects.toMatchObject({ status: 403 });
    await expect(archiveTracker(db, emma, id, true)).rejects.toMatchObject({ status: 403 });
    const [finance] = await db.query<{ id: string }>("select id from org_unit where name = 'Finance' and tenant_id = $1", [admin.tenantId]);
    await share({ audience: "unit", unitId: finance.id, audienceEdits: true });
    expect((await opened(fay, id)).tracker.level).toBe("edit"); await expect(opened(hugo, id)).rejects.toMatchObject({ status: 404 }); await expect(opened(emma, id)).rejects.toMatchObject({ status: 404 });
    await share({ audience: "everyone" });
    expect((await opened(emma, id)).tracker.level).toBe("view"); await expect(opened(client, id)).rejects.toMatchObject({ status: 404 });
    expect((await listAudit(db, admin, {})).entries.some((e) => e.entity === "tracker_row")).toBe(true);
  });
  it("refuses a column change that existing rows do not fit", async () => {
    const { tracker } = await opened(ceo, id);
    await expect(updateTracker(db, ceo, id, definition({ fields: fields.map((f) => (f.key === "client" ? { ...f, type: "number" } : f)) }), tracker.version)).rejects.toMatchObject({ code: "row_errors" });
    await expect(createTracker(db, hugo, definition({ name: "Import" }), [{ client: "A" }])).rejects.toMatchObject({ status: 403 });
    await expect(createTracker(db, client, definition({ name: "Mine" }))).rejects.toMatchObject({ status: 403 });
    await expect(kpi(hugo, { name: "Peek", department: "Operations", trackerId: (await createTracker(db, ceo, definition({ name: "Secret" }))).id, trackerMeasure: { measure: "count" } })).rejects.toMatchObject({ status: 404 });
  });
});

describe("KPI library and scorecards", () => {
  it("rates in both directions and finds period starts", () => {
    const up = { direction: "higher" as const, target: 100, amber: 80 }, down = { direction: "lower" as const, target: 5, amber: 8 };
    expect([100, 80, 79].map((v) => rate(v, up))).toEqual(["green", "amber", "red"]); expect([5, 8, 9].map((v) => rate(v, down))).toEqual(["green", "amber", "red"]);
    expect([achievement(50, up), achievement(150, up), achievement(10, down), achievement(0, { direction: "lower", target: 0 }), achievement(1, { direction: "higher", target: 0 })]).toEqual([50, 100, 50, 100, null]);
    expect([periodOf("2027-01-03", "weekly"), periodOf("2027-05-20", "quarterly"), lastFullPeriod("2027-01-10", "monthly"), lastFullPeriod("2027-03-31", "annual")]).toEqual(["2026-12-28", "2027-04-01", "2026-12-01", "2026-01-01"]);
  });
  it("shows missing figures as missing, never as zero, and says how much of a score is covered", async () => {
    const [a, b] = [await kpi(hugo, { name: "Calls answered", department: "Operations", ownerId: emma.membershipId, validatorId: hugo.membershipId }), await kpi(hugo, { name: "Quality", department: "Operations", ownerId: hugo.membershipId })];
    const card = await saveScorecard(db, hugo, scorecardSchema.parse({ name: "Operations", subject: "department", department: "Operations", items: [{ kpiId: a.id, weight: 3 }, { kpiId: b.id, weight: 1 }] }));
    const view = async () => (await listScorecards(db, hugo)).find((s) => s.id === card.id)!;
    expect(await view()).toMatchObject({ score: null, coverage: 0 });
    await enter(emma, a.id, 60);
    expect(await view()).toMatchObject({ score: 60, coverage: 75, missing: [b.id] });
    await enter(emma, a.id, 90, addDays(`${lastMonth}-01`, -40));
    expect((await listKpis(db, hugo)).find((k) => k.id === a.id)!.now).toMatchObject({ value: 60, rating: "red", validated: false });
    await expect(validateReading(db, emma, a.id, `${lastMonth}-01`)).rejects.toMatchObject({ status: 403 });
    await validateReading(db, hugo, a.id, `${lastMonth}-01`);
    expect((await listKpis(db, hugo)).find((k) => k.id === a.id)!.now!.validated).toBe(true);
    await enter(emma, a.id, 61);
    expect((await listKpis(db, hugo)).find((k) => k.id === a.id)!.now!.validated).toBe(false);
    const alerts = await db.query<{ membership_id: string }>("select membership_id from notification where kind = 'kpi_red' and dedupe_key like $1", [`kpi:${a.id}:%`]);
    expect(alerts.map((n) => n.membership_id)).toEqual([emma.membershipId]);
    await tick(db, new Date(`${month}-20T10:00:00Z`)); await tick(db, new Date(`${month}-20T12:00:00Z`));
    expect(await db.query("select 1 from notification where kind = 'kpi_missing' and membership_id = $1 and dedupe_key = $2", [hugo.membershipId, `kpi:${b.id}:${lastMonth}-01:missing`])).toHaveLength(1);
  });
  it("keeps departments apart", async () => {
    const [a] = (await listKpis(db, hugo)).filter((k) => k.department === "Operations");
    expect((await listKpis(db, fay)).some((k) => k.department === "Operations")).toBe(false); expect(await listScorecards(db, outsider)).toEqual([]);
    await expect(enter(fay, a.id, 1)).rejects.toMatchObject({ status: 404 });
    await expect(kpi(hugo, { name: "Cash", department: "Finance" })).rejects.toMatchObject({ status: 403 });
    await expect(kpi(emma, { name: "Mine", department: "Operations" })).rejects.toMatchObject({ status: 403 });
    await expect(saveScorecard(db, hugo, scorecardSchema.parse({ name: "Health", subject: "company", department: "Operations", isHealth: true, items: [{ kpiId: a.id, weight: 1 }] }))).rejects.toMatchObject({ status: 403 });
    await expect(enter(emma, a.id, 5, addDays(now, 1))).rejects.toMatchObject({ status: 400 });
  });
});

describe("contracts", () => {
  let id: string;
  const base = { ref: "C-1", client: "Acme", title: "Support", currency: "ZMW", value: 12000, startDate: `${lastMonth}-01`, endDate: addDays(now, 60), noticeDays: 90 };
  const mine = async (who: Actor) => (await listContracts(db, who)).find((c) => c.id === id)!;
  it("follows delivery through to payment and points out what does not match", async () => {
    ({ id } = await saveContract(db, ceo, contractSchema.parse({ ...base, ownerId: hugo.membershipId, department: "Operations", portalMembers: [client.membershipId], obligations: [{ id: "o1", text: "Monthly report", due: now }] })));
    const at = { contractId: id, period: lastMonth };
    await period(hugo, { action: "deliver", ...at, entitled: 1000, delivered: 95 });
    await expect(period(hugo, { action: "verify", ...at })).rejects.toMatchObject({ status: 403 });
    await period(ceo, { action: "money", ...at, earned: 900, deductions: 50, invoiced: 1000, invoiceDue: addDays(now, -1), paid: 400 });
    expect((await mine(ceo)).periods[0].issues).toEqual([
      { kind: "missing", text: "Delivery not verified" }, { kind: "difference", text: "Invoiced before delivery was verified", amount: 1000 }, { kind: "difference", text: "Earned less than the contract allows", amount: 100 },
      { kind: "difference", text: "Invoiced more than was earned", amount: 150 }, { kind: "difference", text: "Invoice overdue, part paid", amount: 600 }]);
    await period(ceo, { action: "verify", ...at });
    await expect(period(ceo, { action: "reconcile", ...at })).rejects.toMatchObject({ code: "unexplained" });
    await period(ceo, { action: "reconcile", ...at, note: "Credit note agreed" });
    expect(await mine(ceo)).toMatchObject({ outstanding: 600, renewalRisk: ["The notice period has started", "Money or delivery does not match the contract"] });
    expect((await mine(ceo)).periods[0].reconciled_at).toBeTruthy();
    await period(hugo, { action: "deliver", ...at, entitled: 1000, delivered: 96 });
    expect((await mine(ceo)).periods[0]).toMatchObject({ verified_at: null, reconciled_at: null });
    await tick(db); await tick(db);
    expect(await db.query("select title from notification where kind = 'contract' and membership_id = $1", [hugo.membershipId])).toHaveLength(2);
  });
  it("shows a client only what was shared with them", async () => {
    const secret = await raiseFlag(db, ceo, raiseSchema.parse({ title: "Private matter", category: "Confidential Concern", severity: "P3", ownerId: hugo.membershipId }));
    const open = await raiseFlag(db, ceo, raiseSchema.parse({ title: "Slow replies", category: "Customer Escalation", severity: "P3" }));
    await expect(pack(ceo, { action: "prepare", contractId: id, title: "Review", from: lastMonth, to: month, issueIds: [secret.id] })).rejects.toMatchObject({ status: 404 });
    const made = await pack(ceo, { action: "prepare", contractId: id, title: "Review", from: lastMonth, to: month, issueIds: [open.id] });
    expect(await clientPacks(db, client)).toEqual([]);
    await pack(ceo, { action: "publish", packId: made.id });
    const [seen] = await clientPacks(db, client) as Array<{ content: { delivery: object[] } }>;
    // Unverified delivery is withheld, and money appears only when it was chosen.
    expect(seen.content.delivery).toEqual([{ period: lastMonth, delivered: null, verified: false }]);
    for (const who of [emma, outsider, hugo]) expect(await clientPacks(db, who)).toEqual([]);
    expect(await listContracts(db, client)).toEqual([]); expect(await listKpis(db, client)).toEqual([]);
    await pack(ceo, { action: "withdraw", packId: made.id }); expect(await clientPacks(db, client)).toEqual([]);
  });
  it("limits who can see and change contracts", async () => {
    for (const who of [fay, emma, outsider]) expect(await listContracts(db, who)).toEqual([]);
    await expect(period(fay, { action: "deliver", contractId: id, period: lastMonth, entitled: 1, delivered: 1 })).rejects.toMatchObject({ status: 404 });
    await expect(saveContract(db, ceo, contractSchema.parse({ ...base, id, version: 99 }))).rejects.toMatchObject({ status: 409 });
    await expect(period(ceo, { action: "deliver", contractId: id, period: "2020-01", entitled: 1, delivered: 1 })).rejects.toMatchObject({ status: 400 });
  });
});
