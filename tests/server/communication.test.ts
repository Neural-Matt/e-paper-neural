import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { savePolicy } from "@/server/admin";
import { announceSchema, listAnnouncements, markAnnouncement, publishAnnouncement } from "@/server/announcements";
import { actionSchema, actOnCommitment, listCommitments } from "@/server/commitments";
import type { Database } from "@/server/db";
import { raiseFlag, raiseSchema } from "@/server/flags";
import { changeConversation, changeMessage, conversationSchema, convertMessage, convertSchema, listConversations, messageSchema, messageVersions, readMessages, searchMessages, sendMessage, sendSchema, startConversation, startSchema } from "@/server/messages";
import { policySchema } from "@/server/policy";
import { saveRecord } from "@/server/records";
import type { Actor } from "@/server/tenancy";
import { consolidate, defaultQuestions, listUpdates, nextDue, saveTemplate, submitSchema, submitUpdate, templateSchema, updateFacts } from "@/server/updates";
import { tick } from "@/server/worker";
import { addMember, company, testDb } from "./helpers";

let db: Database, admin: Actor, ceo: Actor, hugo: Actor, fay: Actor, emma: Actor, guest: Actor, outsider: Actor;
const start = async (who: Actor, input: object) => (await startConversation(db, who, startSchema.parse(input))).id;
const say = async (who: Actor, conversationId: string, body: string, extra: object = {}) => (await sendMessage(db, who, sendSchema.parse({ conversationId, body, ...extra }))).id;
const read = async (who: Actor, id: string, page = {}) => (await readMessages(db, who, id, page)).messages as Array<Record<string, unknown> & { id: string; body: string }>;
const change = (who: Actor, input: object) => changeConversation(db, who, conversationSchema.parse(input));
const edit = (who: Actor, input: object) => changeMessage(db, who, messageSchema.parse(input));
const kinds = async (who: Actor) => (await db.query<{ kind: string }>("select kind from notification where membership_id = $1 order by created_at", [who.membershipId])).map((n) => n.kind);

beforeAll(async () => {
  vi.stubEnv("SMTP_URL", ""); vi.stubEnv("RESEND_API_KEY", "");
  db = await testDb();
  admin = await company(db, "Alpha", "alice");
  outsider = await company(db, "Beta", "zoe");
  ceo = await addMember(db, admin.tenantId, "carol", "ceo");
  hugo = await addMember(db, admin.tenantId, "hugo", "head_of_department", "Operations");
  fay = await addMember(db, admin.tenantId, "fay", "head_of_department", "Finance");
  emma = await addMember(db, admin.tenantId, "emma", "employee", "Operations");
  guest = await addMember(db, admin.tenantId, "gail", "consultant");
  await savePolicy(db, admin, policySchema.parse({ digest: false, executiveId: ceo.membershipId }));
});
afterAll(async () => { vi.unstubAllEnvs(); await db.close(); });

describe("conversations", () => {
  it("keeps private conversations private, including from administrators", async () => {
    const id = await start(ceo, { kind: "direct", member: hugo.membershipId });
    expect(await start(hugo, { kind: "direct", member: ceo.membershipId })).toBe(id);
    const message = await say(ceo, id, "Reorganisation plan");
    for (const who of [admin, emma, outsider]) {
      await expect(read(who, id)).rejects.toMatchObject({ status: 404 });
      await expect(say(who, id, "hello")).rejects.toMatchObject({ status: 404 });
      await expect(edit(who, { id: message, action: "pin" })).rejects.toMatchObject({ status: 404 });
      expect(await searchMessages(db, who, "Reorganisation", false)).toEqual([]);
    }
    expect(await searchMessages(db, hugo, "reorganisation", false)).toHaveLength(1);
    expect(await searchMessages(db, hugo, "%", false)).toEqual([]);
  });
  it("sends one notice for an unread run, and counts unread messages", async () => {
    const id = await start(ceo, { kind: "direct", member: emma.membershipId });
    await say(ceo, id, "One"); await say(ceo, id, "Two");
    expect((await kinds(emma)).filter((k) => k === "message")).toHaveLength(1);
    const unread = async () => ((await listConversations(db, emma)).conversations as Array<{ id: string; unread: number }>).find((c) => c.id === id)?.unread;
    expect(await unread()).toBe(2);
    await read(emma, id); expect(await unread()).toBe(0);
    await say(ceo, id, "Three"); expect((await kinds(emma)).filter((k) => k === "message")).toHaveLength(2);
  });
  it("keeps edit history, and lets only the author edit or delete", async () => {
    const id = await start(ceo, { kind: "group", name: "Leads", members: [hugo.membershipId, fay.membershipId] });
    const m = await say(hugo, id, "Budget is 10");
    await expect(edit(ceo, { id: m, action: "edit", body: "x" })).rejects.toMatchObject({ status: 403 });
    await edit(hugo, { id: m, action: "edit", body: "Budget is 12" });
    expect(await messageVersions(db, fay, Number(m))).toEqual([expect.objectContaining({ body: "Budget is 10" })]);
    await edit(hugo, { id: m, action: "delete" });
    expect((await read(fay, id))[0]).toMatchObject({ deleted: true, body: "" });
    await expect(messageVersions(db, fay, Number(m))).rejects.toMatchObject({ status: 409 });
  });
  it("controls who joins, and stops people who leave from reading on", async () => {
    const open = await start(admin, { kind: "channel", name: "General", open: true }), closed = await start(ceo, { kind: "channel", name: "Board", open: false, members: [fay.membershipId] });
    await say(emma, open, "Morning");
    await expect(read(emma, closed)).rejects.toMatchObject({ status: 404 });
    await expect(change(fay, { id: closed, action: "add", member: emma.membershipId })).rejects.toMatchObject({ status: 403 });
    await change(ceo, { id: closed, action: "remove", member: fay.membershipId });
    await expect(read(fay, closed)).rejects.toMatchObject({ status: 404 });
    // A consultant sees only what they were invited to.
    expect((await listConversations(db, guest)).channels).toEqual([]);
    await expect(read(guest, open)).rejects.toMatchObject({ status: 404 });
    await expect(start(guest, { kind: "direct", member: ceo.membershipId })).rejects.toMatchObject({ status: 403 });
    await change(admin, { id: open, action: "add", member: guest.membershipId });
    expect((await read(guest, open)).map((m) => m.body)).toEqual(["Morning"]);
  });
  it("gives a record's discussion exactly the record's access", async () => {
    await saveRecord(db, admin, "financeLedger", { id: "pay", category: "Pay" });
    await expect(start(emma, { kind: "record", collection: "financeLedger", recordId: "pay" })).rejects.toMatchObject({ status: 404 });
    const id = await start(ceo, { kind: "record", collection: "financeLedger", recordId: "pay" });
    await say(ceo, id, "Too high", { mentions: [emma.membershipId, admin.membershipId] });
    expect(await kinds(emma)).not.toContain("mention"); expect(await kinds(admin)).toContain("mention");
    await expect(read(emma, id)).rejects.toMatchObject({ status: 404 });
    const secret = await raiseFlag(db, emma, raiseSchema.parse({ category: "Confidential Concern", severity: "P2", title: "About Hugo", implicated: [hugo.membershipId] }));
    const talk = await start(emma, { kind: "record", collection: "flag", recordId: secret.id });
    await say(emma, talk, "More detail", { mentions: [hugo.membershipId, ceo.membershipId] });
    await expect(read(hugo, talk)).rejects.toMatchObject({ status: 404 });
    expect(await kinds(hugo)).not.toContain("mention"); expect((await read(ceo, talk))[0].body).toBe("More detail");
  });
});

describe("Scenario B: message to commitment", () => {
  it("follows a message through to a verified result", async () => {
    const id = await start(ceo, { kind: "direct", member: hugo.membershipId });
    const messageId = await say(ceo, id, "Please get abandonment under 5% by the end of January");
    const { created } = await convertMessage(db, ceo, convertSchema.parse({ messageId, to: "commitment", commitment: { title: "Abandonment under 5%", owners: [hugo.membershipId], dueDate: "2027-01-29", criteria: "Weekly average below 5%" } }));
    expect((await read(hugo, id)).at(-1)?.links).toEqual([{ kind: "commitment", id: created[0].id, ref: created[0].ref }]);
    for (const [who, action] of [[hugo, "accept"], [hugo, "submit"], [ceo, "verify"]] as const) await actOnCommitment(db, who, actionSchema.parse({ id: created[0].id, action }));
    const [c] = (await listCommitments(db, ceo)) as Array<Record<string, unknown>>;
    expect(c).toMatchObject({ state: "verified_closed", data: { criteria: "Weekly average below 5%", sourceMessage: { conversationId: id } } });
  });
  it("needs access to the message and the right to create the work", async () => {
    const id = await start(ceo, { kind: "direct", member: emma.membershipId }), messageId = await say(ceo, id, "Tell Hugo");
    const input = (owner: Actor) => convertSchema.parse({ messageId, to: "commitment", commitment: { title: "X", owners: [owner.membershipId], dueDate: "2027-01-29" } });
    await expect(convertMessage(db, admin, input(hugo))).rejects.toMatchObject({ status: 404 });
    await expect(convertMessage(db, emma, input(hugo))).rejects.toMatchObject({ status: 403 });
    await convertMessage(db, emma, convertSchema.parse({ messageId, to: "issue", issue: { category: "Confidential Concern", severity: "P3", title: "Quietly" } }));
    expect((await read(ceo, id)).at(-1)?.links).toEqual([]);
  });
});

describe("announcements", () => {
  it("reaches the right people, tracks confirmation and reminds once", async () => {
    expect(() => publishAnnouncement(db, emma, announceSchema.parse({ title: "Party", body: "Now" }))).toThrow(/permission/);
    const [unit] = await db.query<{ id: string }>("select id from org_unit where name = 'Operations'");
    const { id } = await publishAnnouncement(db, ceo, announceSchema.parse({ kind: "Policy update", title: "Leave policy", body: "Read this", unitId: unit.id, mustAcknowledge: true }));
    expect(await kinds(emma)).toContain("announcement"); expect(await kinds(fay)).not.toContain("announcement");
    await expect(markAnnouncement(db, fay, { id, action: "acknowledge" })).rejects.toMatchObject({ status: 404 });
    expect(await listAnnouncements(db, fay)).toEqual([]);
    await markAnnouncement(db, emma, { id, action: "acknowledge" });
    expect((await listAnnouncements(db, ceo))[0]).toMatchObject({ audience: 2, acknowledged: 1, outstanding: ["hugo"] });
    expect((await listAnnouncements(db, emma))[0]).toMatchObject({ audience: null, outstanding: null });
    const later = new Date(Date.now() + 49 * 3_600_000); later.setUTCHours(12); await tick(db, later); await tick(db, later);
    expect((await kinds(hugo)).filter((k) => k === "announcement_reminder")).toHaveLength(1); expect(await kinds(emma)).not.toContain("announcement_reminder");
  });
  it("holds scheduled announcements until their time", async () => {
    await publishAnnouncement(db, ceo, announceSchema.parse({ title: "Later", body: "Soon", publishAt: new Date(Date.now() + 3_600_000).toISOString() }));
    const titles = async () => ((await listAnnouncements(db, emma)) as Array<{ title: string }>).map((a) => a.title);
    expect(await titles()).not.toContain("Later");
    const before = (await kinds(emma)).filter((k) => k === "announcement").length;
    await tick(db, new Date(Date.now() + 7_200_000));
    expect((await kinds(emma)).filter((k) => k === "announcement")).toHaveLength(before + 1);
  });
});

describe("Scenario D: departmental reports", () => {
  const policy = policySchema.parse({});
  const entry = async (who: Actor) => ((await listUpdates(db, who)).mine as Array<{ id: string }>)[0].id;
  let templateId = "";
  it("works out deadlines", () => {
    expect(nextDue({ cadence: "weekly", due_day: 5 }, "2027-01-04", policy)).toBe("2027-01-08");
    expect(nextDue({ cadence: "monthly", due_day: 31 }, "2027-02-10", policy)).toBe("2027-02-28");
    expect(nextDue({ cadence: "quarterly", due_day: 10 }, "2027-01-11", policy)).toBe("2027-04-10");
    expect(nextDue({ cadence: "annual", due_day: 5 }, "2027-01-06", policy)).toBe("2028-01-05");
    expect(nextDue({ cadence: "daily", due_day: 0 }, "2027-01-09", policy)).toBe("2027-01-11");
  });
  it("asks heads, chases, and names who is missing", async () => {
    ({ id: templateId } = await saveTemplate(db, ceo, templateSchema.parse({ name: "Weekly report", cadence: "weekly", dueDay: 5, dueTime: "16:00", audience: "heads", questions: defaultQuestions })));
    for (const at of ["2027-01-07T07:00:00Z", "2027-01-07T08:00:00Z"]) await tick(db, new Date(at));
    expect((await kinds(hugo)).filter((k) => k === "update_requested")).toHaveLength(1); expect(await kinds(emma)).not.toContain("update_requested");
    const send = (who: Actor, id: string, answers: object, status: string | null = "on_track") => submitUpdate(db, who, submitSchema.parse({ id, answers, status, submit: true }));
    const hers = await entry(hugo);
    await expect(send(fay, hers, {})).rejects.toMatchObject({ status: 404 });
    await expect(send(hugo, hers, { achievements: "Done" })).rejects.toThrow(/Please answer/);
    await send(hugo, hers, { achievements: "Hired 5 agents", next: "Train them", risks: "Dialler contract ends in March", blockers: "No trainer" }, "at_risk");
    await tick(db, new Date("2027-01-09T08:00:00Z"));
    expect(await kinds(fay)).toContain("update_missing"); expect(await kinds(hugo)).not.toContain("update_missing"); expect(await kinds(ceo)).toContain("update_missing");
  });
  it("combines them for management without inventing anything", async () => {
    const report = await consolidate(db, ceo, templateId, "2027-01-08");
    expect(report).toMatchObject({ requested: 2, submitted: 1, missing: [{ person: "fay", department: "Finance", overdue: false }] });
    expect(report.sections.find((s) => s.purpose === "risks")?.entries).toEqual([{ person: "hugo", department: "Operations", question: "What risks are emerging?", text: "Dialler contract ends in March" }]);
    expect(report.suggestedActions.map((a) => a.title)).toEqual(["Remove blocker: No trainer", "Reduce risk: Dialler contract ends in March"]);
    for (const who of [emma, fay, outsider]) {
      const seen = await consolidate(db, who, templateId, "2027-01-08").catch(() => null);
      expect(JSON.stringify(seen)).not.toContain("Dialler");
    }
  });
  it("hides drafts, and offers facts Titan already has", async () => {
    await submitUpdate(db, fay, submitSchema.parse({ id: await entry(fay), answers: { achievements: "Draft secret" }, status: null, submit: false }));
    expect(JSON.stringify(await consolidate(db, ceo, templateId, "2027-01-08"))).not.toContain("Draft secret");
    await saveRecord(db, fay, "actions", { id: "f1", title: "Chase invoices", owner: "fay", status: "Open", dueDate: "2020-01-01" });
    expect((await updateFacts(db, fay, await entry(fay))).facts.outstanding[0]).toMatch(/Chase invoices \(was due 2020-01-01\)/);
    await expect(updateFacts(db, hugo, await entry(fay))).rejects.toMatchObject({ status: 404 });
  });
});
