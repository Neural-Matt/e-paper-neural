import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Database } from "@/server/db";
import { testDb } from "./helpers";

// Exercises the real route handlers, with real sessions and cookies, against a real database.
const holder = vi.hoisted(() => ({ db: undefined as Database | undefined }));
vi.mock("@/server/db", async (original) => ({ ...(await original<typeof import("@/server/db")>()), databaseConfigured: () => true, getDb: async () => holder.db! }));

const ORIGIN = "http://localhost:3000";
const PASSWORD = "correct horse battery";
type Handler = (request: Request) => Promise<Response>;
type Json = Record<string, unknown> & { ok?: boolean; code?: string; records?: Array<{ id: string }>; token?: string; link?: string };

async function call(handler: Handler, method: string, path: string, options: { cookie?: string; body?: unknown; origin?: string | null } = {}) {
  const headers = new Headers({ "Content-Type": "application/json", host: "localhost:3000" });
  if (options.cookie) headers.set("cookie", options.cookie);
  if (options.origin !== null) headers.set("origin", options.origin ?? ORIGIN);
  const response = await handler(new Request(`${ORIGIN}${path}`, { method, headers, body: options.body === undefined ? undefined : JSON.stringify(options.body) }));
  return { status: response.status, json: (await response.json().catch(() => ({}))) as Json, cookie: response.headers.getSetCookie().map((c) => c.split(";")[0]).join("; "), raw: response.headers.getSetCookie() };
}

let auth: { POST: Handler }, records: { GET: Handler; PUT: Handler; DELETE: Handler }, importer: { POST: Handler }, session: { GET: Handler; POST: Handler };
let onboarding: { POST: Handler }, invitations: { POST: Handler }, ai: { GET: Handler; POST: Handler }, notify: { GET: Handler; POST: Handler };
let alice: string, bob: string, emma: string, tenantA: string, tenantB: string;
const signIn = (email: string, password = PASSWORD) => call(auth.POST, "POST", "/api/auth/sign-in/email", { body: { email, password } });
const create = (organisation: string, email: string, setupCode = "test-setup-code") =>
  call(onboarding.POST, "POST", "/api/v1/onboarding", { body: { kind: "create", requireMfa: false, setupCode, organisation, name: email.split("@")[0], email, password: PASSWORD } });

beforeAll(async () => {
  vi.stubEnv("TITAN_SETUP_CODE", "test-setup-code");
  vi.stubEnv("SMTP_URL", "");
  vi.stubEnv("RESEND_API_KEY", "");
  holder.db = await testDb();
  auth = await import("@/app/api/auth/[...all]/route");
  records = await import("@/app/api/v1/records/route");
  importer = await import("@/app/api/v1/records/import/route");
  session = await import("@/app/api/v1/session/route");
  onboarding = await import("@/app/api/v1/onboarding/route");
  invitations = await import("@/app/api/v1/invitations/route");
  ai = await import("@/app/api/ai/route");
  notify = await import("@/app/api/notify/route");
  tenantA = (await create("Alpha", "alice@a.test")).json.tenantId as string;
  tenantB = (await create("Beta", "bob@b.test")).json.tenantId as string;
  alice = (await signIn("alice@a.test")).cookie;
  bob = (await signIn("bob@b.test")).cookie;
  await call(records.PUT, "PUT", "/api/v1/records", { cookie: alice, body: { collection: "actions", data: { id: "a1", title: "Alpha secret" } } });
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await holder.db?.close();
});

describe("accounts", () => {
  it("creates organisations and signs in", () => {
    expect(tenantA && tenantB && alice && bob).toBeTruthy();
  });
  it("refuses a wrong setup code", async () => {
    expect((await create("Evil", "eve@e.test", "wrong-setup-code")).status).toBe(403);
  });
  it("refuses sign-up through the auth API", async () => {
    await call(auth.POST, "POST", "/api/auth/sign-up/email", { body: { name: "Eve", email: "eve@e.test", password: PASSWORD } });
    expect(await holder.db!.query("select 1 from auth_user where email = 'eve@e.test'")).toEqual([]);
  });
  it("refuses a wrong password, and stores only a hash", async () => {
    expect((await signIn("alice@a.test", "not the password")).status).toBe(401);
    const [row] = await holder.db!.query<{ password: string }>("select password from auth_account limit 1");
    expect(row.password).not.toContain(PASSWORD);
  });
  it("uses HttpOnly session cookies", async () => {
    const { raw } = await signIn("alice@a.test");
    expect(raw.find((c) => c.includes("session_token"))).toMatch(/HttpOnly/i);
  });
  it("invites a colleague once, for one use only", async () => {
    const sent = await call(invitations.POST, "POST", "/api/v1/invitations", { cookie: alice, body: { email: "emma@a.test", name: "Emma", role: "employee" } });
    expect(sent.json).toMatchObject({ ok: true, emailed: false });
    const token = sent.json.link!.split("#")[1];
    const accept = () => call(onboarding.POST, "POST", "/api/v1/onboarding", { body: { kind: "accept", token, password: PASSWORD } });
    expect((await accept()).status).toBe(200);
    expect((await accept()).status).toBe(404);
    emma = (await signIn("emma@a.test")).cookie;
    expect((await call(session.GET, "GET", "/api/v1/session", { cookie: emma })).json).toMatchObject({ member: { role: "employee" }, tenant: { id: tenantA } });
  });
  it("lets an existing account accept an invitation sent to its own email only", async () => {
    const accept = await import("@/app/api/v1/invitations/accept/route");
    const sent = await call(invitations.POST, "POST", "/api/v1/invitations", { cookie: alice, body: { email: "bob@b.test", name: "Bob at Alpha", role: "auditor" } });
    const body = { token: sent.json.link!.split("#")[1] };
    expect((await call(accept.POST, "POST", "/api/v1/invitations/accept", { cookie: emma, body })).status).toBe(403);
    expect((await call(accept.POST, "POST", "/api/v1/invitations/accept", { cookie: bob, body })).status).toBe(200);
    expect((await call(session.POST, "POST", "/api/v1/session", { cookie: bob, body: { tenantId: tenantA } })).status).toBe(200);
    await holder.db!.query("update membership set status = 'removed' where tenant_id = $1 and email = 'bob@b.test'", [tenantA]);
  });
  it("does not let an employee invite people", async () => {
    expect((await call(invitations.POST, "POST", "/api/v1/invitations", { cookie: emma, body: { email: "x@a.test", name: "X", role: "super_admin" } })).status).toBe(403);
  });
  it("signing out ends the session on the server", async () => {
    const { cookie } = await signIn("alice@a.test");
    await call(auth.POST, "POST", "/api/auth/sign-out", { cookie, body: {} });
    expect((await call(records.GET, "GET", "/api/v1/records", { cookie })).status).toBe(401);
  });
});

describe("API isolation (Scenario G)", () => {
  it("refuses every data route without a session", async () => {
    expect((await call(records.GET, "GET", "/api/v1/records")).status).toBe(401);
    expect((await call(records.PUT, "PUT", "/api/v1/records", { body: { collection: "actions", data: {} } })).status).toBe(401);
    expect((await call(records.DELETE, "DELETE", "/api/v1/records", { body: { collection: "actions", id: "a1" } })).status).toBe(401);
    expect((await call(importer.POST, "POST", "/api/v1/records/import", { body: { items: [] } })).status).toBe(401);
    expect((await call(ai.POST, "POST", "/api/ai", { body: { task: "test" } })).status).toBe(401);
    expect((await call(notify.POST, "POST", "/api/notify", { body: {} })).status).toBe(401);
  });
  it("ignores a forged organisation cookie", async () => {
    const forged = await call(records.GET, "GET", "/api/v1/records", { cookie: `${bob}; titan-tenant=${tenantA}` });
    expect(forged.status).toBe(403);
    expect(JSON.stringify(forged.json)).not.toContain("Alpha secret");
    expect((await call(session.POST, "POST", "/api/v1/session", { cookie: bob, body: { tenantId: tenantA } })).status).toBe(403);
  });
  it("hides and protects records by direct id", async () => {
    expect((await call(records.GET, "GET", "/api/v1/records", { cookie: bob })).json.records).toEqual([]);
    expect((await call(records.DELETE, "DELETE", "/api/v1/records", { cookie: bob, body: { collection: "actions", id: "a1" } })).status).toBe(404);
  });
  it("hides other people's records from an employee in the same company", async () => {
    expect((await call(records.GET, "GET", "/api/v1/records", { cookie: emma })).json.records).toEqual([]);
    expect((await call(importer.POST, "POST", "/api/v1/records/import", { cookie: emma, body: { items: [{ collection: "actions", data: { title: "x" } }] } })).status).toBe(403);
  });
  it("refuses writes sent from another site", async () => {
    const body = { collection: "actions", data: { title: "forged" } };
    expect((await call(records.PUT, "PUT", "/api/v1/records", { cookie: alice, body, origin: "https://evil.test" })).json.code).toBe("bad_origin");
    expect((await call(records.PUT, "PUT", "/api/v1/records", { cookie: alice, body, origin: null })).json.code).toBe("bad_origin");
  });
  it("does not leak internal details on malformed input", async () => {
    const bad = await call(records.PUT, "PUT", "/api/v1/records", { cookie: alice, body: { collection: 5 } });
    expect(bad.status).toBe(400);
    expect(JSON.stringify(bad.json)).not.toMatch(/select|insert|postgres/i);
  });
  it("limits AI requests per member", async () => {
    vi.stubEnv("AI_BASE_URL", "");
    vi.stubEnv("AI_API_KEY", "");
    const results = [];
    for (let i = 0; i < 31; i++) results.push((await call(ai.POST, "POST", "/api/ai", { cookie: alice, body: { task: "test" } })).json.code);
    expect(results[29]).toBeUndefined();
    expect(results[30]).toBe("rate_limited");
  });
});

describe("outbound address checks", () => {
  it("recognises internal addresses", async () => {
    const { isPrivateAddress } = await import("@/server/route-guard");
    for (const ip of ["127.0.0.1", "10.1.2.3", "169.254.169.254", "192.168.0.1", "172.20.0.1", "::1", "::ffff:10.0.0.1", "fd00::1", "fe80::1", "0.0.0.0", "nonsense"]) expect(isPrivateAddress(ip), ip).toBe(true);
    for (const ip of ["8.8.8.8", "1.1.1.1", "2606:4700::1111"]) expect(isPrivateAddress(ip), ip).toBe(false);
  });
  it("refuses internal and plain-http AI addresses in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const { assertPublicUrl } = await import("@/server/route-guard");
    for (const url of ["http://8.8.8.8/v1", "https://127.0.0.1/v1", "https://169.254.169.254/", "https://[::1]/v1", "https://localhost/v1"]) await expect(assertPublicUrl(url), url).rejects.toMatchObject({ status: 400 });
    vi.stubEnv("NODE_ENV", "test");
  });
});

describe("exports and health", () => {
  it("needs the permission, and records each download in the audit log", async () => {
    const { POST } = await import("@/app/api/v1/exports/route"), ask = (cookie: string) => call(POST, "POST", "/api/v1/exports", { cookie, body: { name: "Actions", rows: 3 } });
    expect((await ask(alice)).status).toBe(200); expect((await ask(emma)).status).toBe(403);
    expect(await holder.db!.query("select after->>'name' as name from audit_log where entity = 'data_export'")).toEqual([{ name: "Actions" }]);
  });
  it("reports a scheduler that has not run or has stopped", async () => {
    const { GET } = await import("@/app/api/health/route"), beat = (sql: string) => holder.db!.query(sql);
    await beat("delete from heartbeat"); expect((await GET()).status).toBe(503);
    await beat("insert into heartbeat(name, at) values ('tick', now())"); expect(await (await GET()).json()).toEqual({ ok: true, database: "ok", scheduler: "ok" });
    await beat("update heartbeat set at = now() - interval '2 hours'"); expect(await (await GET()).json()).toMatchObject({ ok: false, scheduler: "late" });
  });
});

describe("sign-in limits", () => {
  it("stops guessing at one account, however it is typed, without blocking others", async () => {
    const tries: number[] = [];
    for (let i = 0; i < 11; i++) tries.push((await signIn(i % 2 ? "Target@example.test" : "target@example.test", "wrong-password-1")).status);
    expect(tries).toEqual([...Array(10).fill(401), 429]);
    expect((await signIn("someone-else@example.test", "wrong-password-1")).status).toBe(401);
  });
});
