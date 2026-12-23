import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { savePolicy } from "@/server/admin";
import type { Database } from "@/server/db";
import { raiseFlag, raiseSchema } from "@/server/flags";
import { actOnDocument, addFile, documentActionSchema, documentSchema, listDocuments, listFiles, readDocument, readFileFor, removeFile, saveDocument, searchEverything, sections } from "@/server/knowledge";
import { actOnMeeting, listMeetings, meetingActionSchema, meetingSchema, readMeeting, saveMeeting, suggestAgenda } from "@/server/meetings";
import { kpiSchema, readingSchema, recordReading, saveKpi, lastFullPeriod } from "@/server/kpis";
import { addDays, dateIn, policySchema } from "@/server/policy";
import { saveRecord } from "@/server/records";
import { listStrategy, reviewSchema, reviewStrategy, saveStrategy, strategySchema } from "@/server/strategy";
import type { Actor } from "@/server/tenancy";
import { createTracker, trackerSchema } from "@/server/trackers";
import { tick } from "@/server/worker";
import { addMember, company, testDb } from "./helpers";

let db: Database, admin: Actor, ceo: Actor, hugo: Actor, fay: Actor, emma: Actor, outsider: Actor, guest: Actor;
const now = dateIn("Africa/Lusaka", new Date()), at = (days: number) => new Date(Date.now() + days * 864e5).toISOString();
const meet = (who: Actor, input: object) => saveMeeting(db, who, meetingSchema.parse({ title: "Weekly", startsAt: at(2), ...input }));
const act = (who: Actor, input: object) => actOnMeeting(db, who, meetingActionSchema.parse(input));
const write = (who: Actor, input: object, body?: string) => saveDocument(db, who, documentSchema.parse({ title: "Leave policy", kind: "Policy", approverId: ceo.membershipId, ...input }), body);
const doc = (who: Actor, action: string, id: string, note = "Fix it") => actOnDocument(db, who, documentActionSchema.parse({ action, id, note }));
const plan = (who: Actor, input: object) => saveStrategy(db, who, strategySchema.parse({ kind: "initiative", title: "Item", ...input }));
const found = async (who: Actor, q: string) => (await searchEverything(db, who, q)).map((h) => h.type);

beforeAll(async () => {
  vi.stubEnv("SMTP_URL", ""); vi.stubEnv("RESEND_API_KEY", "");
  db = await testDb();
  admin = await company(db, "Alpha", "alice"); outsider = await company(db, "Beta", "zoe");
  ceo = await addMember(db, admin.tenantId, "carol", "ceo"); hugo = await addMember(db, admin.tenantId, "hugo", "head_of_department", "Operations"); fay = await addMember(db, admin.tenantId, "fay", "head_of_department", "Finance");
  emma = await addMember(db, admin.tenantId, "emma", "employee", "Operations"); guest = await addMember(db, admin.tenantId, "gail", "consultant");
  await savePolicy(db, admin, policySchema.parse({ digest: false, sendFrom: "00:00" }));
});
afterAll(async () => { vi.unstubAllEnvs(); await db.close(); });

describe("meetings", () => {
  it("are private to the people in them, and lock once minutes are approved", async () => {
    const { id } = await meet(hugo, { people: [emma.membershipId], approverId: ceo.membershipId, repeat: "weekly", agenda: [{ id: "a", title: "Rotas" }] });
    for (const who of [admin, fay, outsider]) { await expect(readMeeting(db, who, id)).rejects.toMatchObject({ status: 404 }); expect(await listMeetings(db, who)).toEqual([]); }
    await expect(act(emma, { action: "decide", id, text: "x" })).rejects.toMatchObject({ status: 403 });
    const version = async () => (await readMeeting(db, hugo, id)).meeting.version, notes = async (extra: object = {}) => act(hugo, { action: "notes", id, version: await version(), notes: "Discussed rotas", agenda: [{ id: "a", title: "Rotas", notes: "ok" }], ...extra });
    await expect(notes({ transcript: "hello" })).rejects.toMatchObject({ code: "no_consent" });
    for (const who of [hugo, emma, ceo]) await act(who, { action: "consent", id, consent: true });
    await notes({ transcript: "hello" }); await act(emma, { action: "consent", id, consent: false }); expect((await readMeeting(db, hugo, id)).meeting.transcript).toBe("");
    const made = await act(hugo, { action: "assign", id, text: "Send rota", ownerId: emma.membershipId, due: addDays(now, 3) }) as { ref: string };
    expect(await db.query("select state from commitment where ref = $1 and tenant_id = $2", [made.ref, admin.tenantId])).toEqual([{ state: "awaiting_acknowledgement" }]);
    await act(hugo, { action: "decide", id, text: "Use new rota", ownerId: emma.membershipId });
    const decision = (await readMeeting(db, emma, id)).outcomes.find((o) => (o as { kind: string }).kind === "decision") as { id: string }, track = (who: Actor, status: string) => act(who, { action: "track", id, outcomeId: decision.id, status, note: "Live now" });
    await expect(track(ceo, "verified")).rejects.toMatchObject({ code: "wrong_state" }); await track(emma, "implemented"); await expect(track(emma, "verified")).rejects.toMatchObject({ status: 403 }); await track(ceo, "verified");
    await act(hugo, { action: "submit", id }); await expect(act(hugo, { action: "approve", id })).rejects.toMatchObject({ status: 403 }); await act(ceo, { action: "approve", id });
    await expect(notes()).rejects.toMatchObject({ code: "locked" });
  });
  it("creates the next meeting once and proposes an agenda from open work", async () => {
    await saveRecord(db, ceo, "decisions", { title: "Hire more", owner: "hugo", businessArea: "Operations", deadline: now, status: "Pending" }); await saveRecord(db, ceo, "decisions", { title: "Secret pay", owner: "fay", businessArea: "Finance", deadline: now, status: "Pending" });
    const later = new Date(Date.now() + 3 * 864e5); await tick(db, later); await tick(db, later);
    const all = await listMeetings(db, hugo) as Array<{ id: string; status: string }>; expect(all).toHaveLength(2);
    const { items } = await suggestAgenda(db, hugo, all.find((m) => m.status === "scheduled")!.id), titles = items.map((i) => i.title);
    expect(titles).toEqual(expect.arrayContaining([expect.stringMatching(/^Review: TB-\d+ Send rota$/), "Decide: Hire more", "Rotas"])); expect(titles.join()).not.toContain("Secret pay");
  });
  it("lets the approver be chosen when the minutes are sent, but never the organiser", async () => {
    const { id } = await saveMeeting(db, ceo, meetingSchema.parse({ title: "No approver", startsAt: new Date().toISOString() })), { meeting } = await readMeeting(db, ceo, id);
    await act(ceo, { action: "notes", id, version: meeting.version, notes: "Agreed", agenda: [] });
    await expect(act(ceo, { action: "submit", id })).rejects.toThrow(/Choose who approves/); await expect(act(ceo, { action: "submit", id, approverId: ceo.membershipId })).rejects.toThrow(/Someone else/);
    await act(ceo, { action: "submit", id, approverId: hugo.membershipId }); await act(hugo, { action: "approve", id }); expect((await readMeeting(db, ceo, id)).meeting.minutes_status).toBe("approved");
  });
});

describe("strategy", () => {
  it("separates results from activity, and names what is missing", async () => {
    const objective = await plan(ceo, { kind: "objective", title: "Grow", perspective: "financial" });
    const kpi = await saveKpi(db, ceo, kpiSchema.parse({ name: "Sales", frequency: "monthly", direction: "higher", target: 100, amber: 80 })), empty = await saveKpi(db, ceo, kpiSchema.parse({ name: "Margin", frequency: "monthly", direction: "higher", target: 100, amber: 80 }));
    await recordReading(db, ceo, readingSchema.parse({ kpiId: kpi.id, date: lastFullPeriod(now, "monthly"), value: 25 }));
    await saveRecord(db, ceo, "projects", { id: "p1", name: "New site", progress: 100, owner: "hugo", department: "Operations", status: "Completed" });
    const item = await plan(ceo, { parentId: objective.id, department: "Operations", kpiIds: [kpi.id, empty.id], projectIds: ["p1"] });
    expect((await listStrategy(db, ceo)).find((s) => s.id === item.id)).toMatchObject({ results: 25, resultsMissing: 1, activity: 100, activityMissing: 0 });
    // The department head sees the item, but only a count of linked figures they may not open.
    expect((await listStrategy(db, hugo)).find((s) => s.id === item.id)).toMatchObject({ kpis: [], results: null, hiddenLinks: 2, activity: 100 });
    expect((await listStrategy(db, fay)).map((s) => s.title)).toEqual(["Grow"]); expect(await listStrategy(db, outsider)).toEqual([]); expect(await listStrategy(db, guest)).toEqual([]);
    await expect(plan(ceo, { id: objective.id, version: 1, kind: "objective", title: "Grow", parentId: item.id })).rejects.toMatchObject({ status: 400 });
    await expect(plan(hugo, { kind: "vision", title: "Mine", department: "Operations" })).rejects.toMatchObject({ status: 403 });
    await expect(reviewStrategy(db, ceo, reviewSchema.parse({ action: "review", id: item.id, status: "achieved", note: "Done" }))).rejects.toMatchObject({ status: 400 });
    await expect(reviewStrategy(db, ceo, reviewSchema.parse({ action: "archive", id: objective.id }))).rejects.toMatchObject({ code: "in_use" });
  });
  it("keeps links the editor cannot see when they save", async () => {
    const parent = await plan(ceo, { title: "Hidden plan", kind: "plan", department: "Finance" }), other = await plan(ceo, { title: "Hidden step", department: "Finance" });
    const { id } = await plan(ceo, { title: "Shared step", department: "Operations", parentId: parent.id, dependsOn: [other.id] });
    const mine = (await listStrategy(db, hugo)).find((s) => s.id === id)!; expect(mine).toMatchObject({ parent_id: null, depends_on: [] });
    await plan(hugo, { id, version: mine.version, title: "Renamed", department: "Operations" });
    expect((await listStrategy(db, ceo)).find((s) => s.id === id)).toMatchObject({ title: "Renamed", parent_id: parent.id, depends_on: [other.id] });
  });
});

describe("documents, files and search", () => {
  it("publishes only approved text, to the right readers, and tracks confirmation", async () => {
    const { id } = await write(hugo, { mustAcknowledge: true }, "Intro\n# Annual leave\nStaff get 24 days.\n# Sick leave\nBring a certificate.");
    await expect(readDocument(db, emma, id)).rejects.toMatchObject({ status: 404 }); expect(await found(emma, "certificate")).toEqual([]);
    await doc(hugo, "submit", id); await expect(doc(hugo, "approve", id)).rejects.toMatchObject({ status: 403 }); await expect(write(hugo, { id }, "Changed")).rejects.toMatchObject({ code: "locked" });
    await doc(ceo, "approve", id); expect(await found(emma, "certificate")).toEqual(["Policy"]); expect(await found(guest, "certificate")).toEqual([]); expect(await found(outsider, "certificate")).toEqual([]);
    expect((await searchEverything(db, emma, "sick leave"))[0]).toMatchObject({ detail: expect.stringMatching(/^Sick leave/) });
    await doc(emma, "acknowledge", id); expect((await readDocument(db, hugo, id)).readers).toContainEqual({ name: "emma", confirmed: true });
    await write(hugo, { id, mustAcknowledge: true }, "# Annual leave\nStaff get 30 days."); expect((await readDocument(db, emma, id)).body).toContain("24 days"); expect((await readDocument(db, hugo, id)).body).toContain("30 days");
    await doc(hugo, "submit", id); await doc(ceo, "approve", id); expect((await listDocuments(db, emma) as Array<{ toConfirm: boolean }>)[0].toConfirm).toBe(true); expect((await readDocument(db, emma, id, 1)).body).toContain("24 days");
    const secret = await write(fay, { title: "Pay bands", audience: "people", classification: "confidential", people: [hugo.membershipId], retainUntil: addDays(now, 5) }, "Salaries"); await doc(fay, "submit", secret.id); await doc(ceo, "approve", secret.id);
    expect(await found(hugo, "salaries")).toEqual(["Policy"]); expect(await found(emma, "salaries")).toEqual([]); expect(await found(admin, "salaries")).toEqual([]); await expect(doc(fay, "archive", secret.id)).rejects.toMatchObject({ code: "retained" });
    expect(() => documentSchema.parse({ title: "x", kind: "Policy", approverId: "a", classification: "confidential" })).toThrow();
    expect(sections("a\n## B\nc\n3.1 Leave rules\nd", "T")).toEqual([{ heading: "T", body: "a" }, { heading: "B", body: "c" }, { heading: "3.1 Leave rules", body: "d" }]);
  });
  it("gives files exactly the access of the item they belong to", async () => {
    const issue = await raiseFlag(db, emma, raiseSchema.parse({ title: "Whistleblow memo", category: "Confidential Concern", severity: "P3", ownerId: ceo.membershipId })), target = { collection: "flag", id: issue.id };
    const { id } = await addFile(db, emma, target, { name: "../proof.pdf", content: Buffer.from("data") });
    expect(Buffer.from((await readFileFor(db, ceo, id)).content).toString()).toBe("data"); expect((await readFileFor(db, ceo, id)).name).toBe(".._proof.pdf");
    for (const who of [hugo, fay, admin === ceo ? fay : hugo, outsider]) { await expect(readFileFor(db, who, id)).rejects.toMatchObject({ status: 404 }); await expect(listFiles(db, who, "flag", issue.id)).rejects.toMatchObject({ status: 404 }); await expect(addFile(db, who, target, { name: "a.pdf", content: Buffer.from("x") })).rejects.toMatchObject({ status: 404 }); expect(await found(who, "whistleblow")).toEqual([]); }
    expect(await found(emma, "whistleblow")).toEqual(["Issue"]);
    expect(() => addFile(db, emma, target, { name: "page.html", content: Buffer.from("x") })).toThrow(/not accepted/); await expect(removeFile(db, ceo, id)).rejects.toMatchObject({ status: 404 }); await removeFile(db, emma, id); await expect(readFileFor(db, ceo, id)).rejects.toMatchObject({ status: 404 });
  });
  it("lets only people who work on a record add files to it", async () => {
    const board = await addMember(db, admin.tenantId, "bella", "board_member"), pdf = { name: "a.pdf", content: Buffer.from("x") };
    const { id } = await saveRecord(db, ceo, "projects", { name: "Fibre route", owner: "hugo", department: "Operations", status: "On Track" }), target = { collection: "projects", id };
    expect(await listFiles(db, board, "projects", id)).toEqual([]); await expect(addFile(db, board, target, pdf)).rejects.toMatchObject({ status: 403 }); await addFile(db, hugo, target, pdf); expect(await listFiles(db, board, "projects", id)).toHaveLength(1);
  });
  it("searches private trackers and records only for people with access, and treats % as text", async () => {
    await createTracker(db, ceo, trackerSchema.parse({ name: "Bonus list", fields: [{ key: "n", label: "Name", type: "text" }] }), [{ n: "Zambezi" }]);
    expect(await found(ceo, "zambezi")).toEqual(["Tracker row"]); expect(await found(admin, "zambezi")).toEqual([]); expect(await found(ceo, "%%")).toEqual([]); expect(await found(fay, "New site")).toEqual([]); expect(await found(hugo, "New site")).toEqual(["Project"]);
  });
});
