import { createServer, Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { Database } from "@/server/db";
import { saveRecord } from "@/server/records";
import type { Actor } from "@/server/tenancy";
import { addWorkMinutes, businessDaysBetween, dateIn, instant, policySchema } from "@/server/policy";
import { stagesFor, tick } from "@/server/worker";
import { addMember, company, testDb } from "./helpers";

let db: Database, admin: Actor, employee: Actor, server: Server;
let failing = false;
const received: Array<{ to: string[]; subject: string; text: string }> = [];
// Friday 2027-01-08 at 08:00 in Lusaka.
const friday = new Date("2027-01-08T06:00:00Z");
// The clock jumps ahead in these tests, so confirmation reminders are held back; accountability.test.ts covers them.
const policy = policySchema.parse({ digest: false, ackHours: 720 });
const notes = (who: Actor) => db.query<{ kind: string; title: string }>("select kind, title from notification where membership_id = $1 and kind <> 'assigned' order by created_at", [who.membershipId]);

beforeAll(async () => {
  db = await testDb();
  admin = await company(db, "Alpha", "alice");
  employee = await addMember(db, admin.tenantId, "emma", "employee", "Operations");
  await db.query("update membership set manager_id = $1 where id = $2", [admin.membershipId, employee.membershipId]);
  await db.query("update tenant set settings = jsonb_build_object('policy', $1::jsonb)", [JSON.stringify(policy)]);
  // Stand-in for the email provider's HTTP API.
  server = createServer((request, response) => {
    let body = "";
    request.on("data", (chunk) => (body += chunk)).on("end", () => {
      if (!failing) received.push(JSON.parse(body));
      response.writeHead(failing ? 500 : 200).end("{}");
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  vi.stubEnv("SMTP_URL", "");
  vi.stubEnv("RESEND_API_KEY", "test");
  vi.stubEnv("RESEND_API_URL", `http://127.0.0.1:${(server.address() as AddressInfo).port}/emails`);
});
afterEach(() => { failing = false; });
afterAll(async () => { vi.unstubAllEnvs(); server.close(); await db.close(); });

describe("dates", () => {
  it("uses the organisation's time zone", () => {
    const late = new Date("2027-01-08T22:30:00Z");
    expect(dateIn("Africa/Lusaka", late)).toBe("2027-01-09");
    expect(dateIn("America/New_York", late)).toBe("2027-01-08");
  });
  it("does not count weekends as business days", () => {
    expect(businessDaysBetween("2027-01-08", "2027-01-10", policy)).toBe(0);
    expect(businessDaysBetween("2027-01-08", "2027-01-11", policy)).toBe(1);
    expect(businessDaysBetween("2027-01-08", "2027-01-12", { ...policy, holidays: ["2027-01-11"] })).toBe(1);
  });
  it("picks one stage", () => {
    const stage = (due: string) => stagesFor(due, "2027-01-08", policy)[0]?.stage ?? null;
    expect(["2027-01-12", "2027-01-11", "2027-01-09", "2027-01-08", "2027-01-07", "2027-01-05", "2026-12-01"].map(stage)).toEqual([null, "due_3", "due_1", "due_0", "overdue_1", "overdue_3", "overdue_5"]);
  });
});

describe("working hours", () => {
  it("counts only working time, across weekends and holidays", () => {
    // Friday 16:00 in Lusaka plus 4 working hours: one on Friday, three on Monday morning.
    expect(addWorkMinutes(new Date("2027-01-08T14:00:00Z"), 240, policy, "Africa/Lusaka").toISOString()).toBe("2027-01-11T09:00:00.000Z");
    expect(addWorkMinutes(new Date("2027-01-08T14:00:00Z"), 240, { ...policy, holidays: ["2027-01-11"] }, "Africa/Lusaka").toISOString()).toBe("2027-01-12T09:00:00.000Z");
  });
  it("handles clock changes", () => {
    expect(instant("2027-03-28", "09:00", "Europe/Paris").toISOString()).toBe("2027-03-28T07:00:00.000Z");
    expect(instant("2027-03-27", "09:00", "Europe/Paris").toISOString()).toBe("2027-03-27T08:00:00.000Z");
  });
});

describe("background automation (Scenario I)", () => {
  it("reminds the owner with no browser involved, and hides details in email", async () => {
    await saveRecord(db, admin, "actions", { id: "x", title: "Secret merger pack", owner: "emma", status: "Open", dueDate: "2027-01-08" });
    const first = await tick(db, friday);
    // Two emails: the assignment itself, then the reminder.
    expect(first).toMatchObject({ notifications: 1, errors: 0, email: { sent: 2 } });
    expect(await notes(employee)).toEqual([{ kind: "due_0", title: "Due today: Secret merger pack" }]);
    expect(received).toHaveLength(2);
    expect(received[0].to).toEqual(["emma@example.test"]);
    expect(JSON.stringify(received)).not.toContain("merger");
  });
  it("does not repeat itself, even when two workers overlap", async () => {
    await tick(db, friday);
    await Promise.all([tick(db, friday), tick(db, friday)]);
    expect(await notes(employee)).toHaveLength(1);
    expect(received).toHaveLength(2);
  });
  it("tells the manager after one business day, not over the weekend", async () => {
    await tick(db, new Date("2027-01-10T06:00:00Z"));
    expect(await notes(admin)).toEqual([]);
    await tick(db, new Date("2027-01-11T06:00:00Z"));
    expect((await notes(admin)).map((n) => n.title)).toEqual(["emma is overdue: Secret merger pack"]);
  });
  it("stops once the item is completed", async () => {
    await saveRecord(db, admin, "actions", { id: "x", title: "Secret merger pack", owner: "emma", status: "Completed", dueDate: "2027-01-08" });
    expect((await tick(db, new Date("2027-01-15T06:00:00Z"))).notifications).toBe(0);
  });
  it("retries failed email later and then delivers it once", async () => {
    received.length = 0;
    failing = true;
    await saveRecord(db, admin, "tasks", { id: "y", title: "Retry me", owner: "emma", dueDate: "2027-01-08" });
    expect((await tick(db, friday)).email).toMatchObject({ sent: 0, retrying: 1 });
    failing = false;
    expect((await tick(db, friday)).email.sent).toBe(0); // still backing off
    await db.query("update job set run_at = now() where status = 'queued'");
    expect((await tick(db, friday)).email.sent).toBe(1);
    expect(received).toHaveLength(1);
  });
  it("gives up after the last attempt and keeps the reason", async () => {
    failing = true;
    await saveRecord(db, admin, "tasks", { id: "z", title: "Always fails", owner: "emma", dueDate: "2027-01-08" });
    for (let i = 0; i < 5; i++) { await tick(db, friday); await db.query("update job set run_at = now() where status = 'queued'"); }
    expect(await db.query("select attempts, last_error from job where status = 'failed'")).toEqual([{ attempts: 5, last_error: "Email provider returned 500" }]);
  });
  it("recovers a job whose worker died", async () => {
    received.length = 0;
    await db.query("update job set status = 'running', attempts = 1, run_at = now() - interval '6 minutes', locked_until = now() - interval '1 minute' where status = 'failed'");
    expect((await tick(db, friday)).email.sent).toBe(1);
  });
  it("survives malformed dates", async () => {
    await saveRecord(db, admin, "tasks", { id: "bad", title: "Bad date", owner: "emma", dueDate: "2027-02-31" });
    await saveRecord(db, admin, "tasks", { id: "worse", title: "Worse", owner: "emma", dueDate: "soon" });
    expect((await tick(db, new Date("2027-03-01T06:00:00Z"))).errors).toBe(0);
  });
  it("keeps email queued when no provider is configured", async () => {
    vi.stubEnv("RESEND_API_KEY", "");
    await saveRecord(db, admin, "tasks", { id: "q", title: "Queued", owner: "emma", dueDate: "2027-01-08" });
    expect(await tick(db, friday)).toMatchObject({ emailConfigured: false, email: { sent: 0, failed: 0 } });
    expect(await db.query("select attempts from job where status = 'queued'")).toContainEqual({ attempts: 0 });
  });
  it("only runs for a caller with the secret", async () => {
    const { GET } = await import("@/app/api/cron/tick/route");
    const url = "http://localhost/api/cron/tick";
    expect((await GET(new Request(url))).status).toBe(401);
    vi.stubEnv("CRON_SECRET", "a-long-enough-secret");
    expect((await GET(new Request(url, { headers: { authorization: "Bearer wrong" } }))).status).toBe(401);
  });
});
