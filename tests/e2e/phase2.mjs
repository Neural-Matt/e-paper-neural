import { chromium } from "playwright-core";
const base = process.env.E2E_URL ?? "http://localhost:3100", PW = "correct horse battery", stamp = Date.now().toString(36);
const browser = await chromium.launch({ channel: "chrome", headless: true });
const results = [], problems = [];
const check = (n, ok, x = "") => { results.push(!!ok); console.log(ok ? "PASS" : "FAIL", n, x); };
const stage = async (n, fn) => { const t = Date.now(); try { await fn(); } catch (e) { check(n, false, e.message.split("\n").slice(0, 5).join(" | "));  } console.log("  ", n, Date.now() - t, "ms"); };
const P = {};
async function person(name, viewport = { width: 1360, height: 900 }) {
  const p = await (await browser.newContext({ viewport })).newPage(); p.setDefaultTimeout(12000); P[name] = p;
  p.on("pageerror", (e) => problems.push(name + ": " + e.message.slice(0, 200)));
  p.on("response", (r) => { if (r.status() >= 500) problems.push(name + ": " + r.status() + " " + r.url()); });
  return p;
}
const call = async (p, path, data, method = "post") => { const r = await p.context().request[method](base + path, { data, headers: { origin: base } }); const j = await r.json(); if (!r.ok()) throw new Error(path + " " + j.error); return j; };
const get = async (p, path) => (await p.context().request.get(base + path)).json();
const dlg = (p) => p.getByRole("dialog"), day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const a = await person("alice"), h = await person("hugo"), e = await person("emma", { width: 390, height: 844 });
let ids = {};
await stage("setup", async () => {
  const mail = (n) => `${n}-${stamp}@example.test`;
  const login = (p, n) => call(p, "/api/auth/sign-in/email", { email: mail(n), password: PW });
  await call(a, "/api/v1/onboarding", { kind: "create", requireMfa: false, setupCode: "local-setup-code", organisation: "Phase2 " + stamp, name: "Alice", email: mail("alice"), password: PW });
  await login(a, "alice");
  const s = await get(a, "/api/v1/session"); const root = (await get(a, "/api/v1/admin")).units.find((u) => u.type === "group").id;
  const unit = await call(a, "/api/v1/admin/units", { name: "Operations", type: "department", parentId: root }, "put");
  for (const [p, n, name, role] of [[h, "hugo", "Hugo", "head_of_department"], [e, "emma", "Emma", "employee"]]) {
    const inv = await call(a, "/api/v1/invitations", { email: mail(n), name, role, orgUnitId: unit.id });
    const token = inv.token ?? new URL(inv.link).searchParams.get("token") ?? inv.link.split("/").pop().replace(/^.*[=#]/, "");
    await call(p, "/api/v1/onboarding", { kind: "accept", token, password: PW }); await login(p, n);
  }
  check("three people set up", true);
});
const tabs = async (tag) => { const o = {}; for (const [k, p] of Object.entries({ a, h, e })) { const t = o[k] = await p.context().newPage(); t.setDefaultTimeout(20000); P[k + tag] = t; t.on("pageerror", (x) => problems.push(k + tag + ": " + x.message.slice(0, 200))); t.on("response", (r) => { if (r.status() >= 500) problems.push(k + tag + ": " + r.status() + " " + r.url()); }); } return o; };
const groups = [
async ({ a, h, e }) => {
await stage("B message to commitment", async () => {
  await h.goto(base + "/messages"); await h.getByRole("button", { name: "New conversation" }).click();
  await dlg(h).getByLabel("Person").selectOption({ label: "Emma" }); await dlg(h).getByRole("button", { name: "Start" }).click();
  const box = h.getByPlaceholder(/Write a message/); await box.fill("Please send the shift report <b>today</b> https://example.test/x."); await box.press("Enter");
  const log = h.getByRole("log", { name: "Messages" }); await log.getByText("Please send the shift report <b>today</b>").waitFor();
  check("message shown as plain text with a safe link", (await log.locator("a[href='https://example.test/x']").getAttribute("rel")) === "noopener noreferrer" && (await log.locator("b").count()) === 0);
  await log.getByRole("button", { name: "Turn into..." }).click(); await h.getByRole("button", { name: /^Commitment/ }).click();
  await dlg(h).getByRole("group", { name: "Owner" }).getByLabel("Emma").check(); await dlg(h).getByLabel("Due date").fill(day(3)); await dlg(h).getByRole("button", { name: "Create", exact: true }).click();
  await log.getByRole("link", { name: /TB-0001/ }).waitFor(); check("message became TB-0001 and links to it", true);
  await e.goto(base + "/messages"); await e.getByRole("button", { name: /Hugo/ }).or(e.getByRole("link", { name: /Hugo/ })).first().click(); await e.getByRole("log").getByText("Please send the shift report").waitFor();
  await e.getByPlaceholder(/Write a message/).fill("Will do"); await e.getByPlaceholder(/Write a message/).press("Enter");
  await log.getByText("Will do").waitFor(); check("reply arrives without reloading", true);
});
await stage("commitment life", async () => {
  await e.goto(base + "/workspace"); await e.getByRole("heading", { name: /Needs my confirmation/ }).waitFor(); await e.getByRole("link", { name: /shift report/ }).first().click();
  await dlg(e).getByRole("button", { name: "Accept", exact: true }).click(); await dlg(e).getByText("Accepted", { exact: true }).first().waitFor();
  check("owner is not offered approval steps", (await dlg(e).getByRole("button", { name: /Verify|Cancel commitment|Reassign/ }).count()) === 0);
  await dlg(e).getByRole("button", { name: "Hand in" }).click(); await dlg(e).getByLabel("Note (optional)").fill("Attached to email"); await dlg(e).getByRole("button", { name: "Hand in" }).last().click();
  await dlg(e).getByText("Waiting for review").first().waitFor();
  await h.goto(base + "/commitments?view=review"); await h.getByRole("link", { name: /shift report/ }).click(); await dlg(h).getByRole("button", { name: "Send back" }).click();
  await dlg(h).getByLabel(/Reason|missing|change/i).first().fill("Add the night shift"); await dlg(h).getByRole("button", { name: "Send back" }).last().click(); await dlg(h).getByText(/Add the night shift/).first().waitFor();
  check("sent back with a reason", true);
  const c = (await get(e, "/api/v1/commitments")).commitments[0]; await call(e, "/api/v1/commitments", { id: c.id, action: "submit", note: "Night shift added" }, "patch");
  await h.reload(); await dlg(h).getByRole("button", { name: "Verify and close" }).click(); await dlg(h).getByText("Verified and closed").first().waitFor(); check("verified and closed by the assigner", true);
});
},
async ({ a, h, e }) => {
await stage("issues", async () => {
  await e.goto(base + "/"); await e.getByRole("button", { name: "Raise an issue" }).click(); const d = dlg(e);
  await d.getByLabel("What is the issue?").fill("Phones are down"); await d.getByLabel("Category").selectOption("Operational Failure"); await d.getByLabel("Severity").selectOption("P1");
  await d.getByText(/1 hour/).first().waitFor(); await d.getByRole("button", { name: "Raise issue" }).click(); await d.getByText("ISS-0001").waitFor(); check("issue raised from any page on a phone", true);
  await h.goto(base + "/inbox"); await h.getByText(/Phones are down/).first().waitFor(); check("department head told in their inbox", true);
  await h.goto(base + "/issues"); await h.getByText("Phones are down").first().click(); await dlg(h).getByRole("button", { name: "Acknowledge" }).click(); await dlg(h).getByRole("button", { name: "Mark resolved" }).waitFor(); check("acknowledged", true);
  const talk = dlg(h).getByPlaceholder(/Write a message/); if (!(await talk.isVisible().catch(() => false))) await dlg(h).getByRole("button", { name: /discussion|discuss/i }).first().click(); await talk.fill("Provider called"); await talk.press("Enter"); await dlg(h).getByText("Provider called").waitFor(); check("issue discussion works", true);
  await h.reload(); await dlg(h).getByRole("button", { name: "Mark resolved" }).click(); await dlg(h).getByLabel("How was it resolved?").fill("Line restored"); for (const l of ["Corrective action", "Root cause"]) if (await dlg(h).getByLabel(l).count()) await dlg(h).getByLabel(l).fill("Cable cut");
  await dlg(h).getByRole("button", { name: "Mark resolved" }).last().click(); await dlg(h).getByText("Waiting to be checked").first().waitFor(); check("resolved, and waiting for someone else to check", true);
});
},
async ({ a, h, e }) => {
await stage("announcement", async () => {
  await a.goto(base + "/messages?tab=announcements"); await a.getByRole("button", { name: "New announcement" }).click(); await dlg(a).getByLabel("Title").fill("New safety rule"); await dlg(a).getByLabel("Announcement", { exact: true }).fill("Wear badges."); await dlg(a).getByLabel(/confirm/i).check(); await dlg(a).getByRole("button", { name: "Publish" }).click();
  await e.goto(base + "/messages?tab=announcements"); await e.getByText("New safety rule").first().click(); await e.getByRole("button", { name: "Confirm I have read this" }).click(); await e.getByText(/You confirmed this/).waitFor();
  await a.reload(); await a.getByText("New safety rule").first().click(); await dlg(a).getByText("Who has confirmed").click(); await dlg(a).getByText(/^Emma, /).waitFor(); await dlg(a).getByText("Who has not confirmed").click(); await dlg(a).getByRole("listitem").filter({ hasText: "Hugo" }).waitFor(); check("confirmed and outstanding names listed", true);
});
await stage("D updates", async () => {
  await a.goto(base + "/updates?tab=setup"); await a.getByRole("button", { name: "New update" }).click(); const d = dlg(a).or(a.locator("form")).first(); await d.getByLabel("Name", { exact: true }).fill("Daily report"); await d.getByLabel("How often").selectOption("daily"); await d.getByLabel("Time").fill("23:59"); await d.getByLabel("Who submits it").selectOption("heads"); await d.getByRole("button", { name: "Save" }).click(); await a.getByLabel("Edit Daily report").waitFor(); check("update set up", true);
  await h.context().request.get(base + "/api/cron/tick", { headers: { authorization: "Bearer local-cron-secret-123" } });
  await h.goto(base + "/updates"); await h.getByRole("button", { name: "Fill from Titan" }).click(); await h.getByRole("status").first().waitFor();
  for (const t of await h.locator("form textarea").all()) if (!(await t.inputValue())) await t.fill("Phones were cut off");
  await h.getByRole("radio", { name: "At risk" }).check(); await h.getByRole("button", { name: "Submit", exact: true }).click(); await h.getByText(/Submitted/).first().waitFor(); check("update submitted with facts filled in", true);
  await a.goto(base + "/updates?tab=reports"); await a.getByText("Daily report").first().click(); await a.getByRole("heading", { name: "Suggested follow-ups" }).waitFor(); check("combined report shows follow-ups", (await a.getByText("Phones were cut off").count()) > 0);
});
await stage("policy", async () => { await a.goto(base + "/administration?tab=organisation"); await a.getByRole("link", { name: /Reminders/ }).or(a.getByRole("tab", { name: /Reminders/ })).or(a.getByRole("button", { name: /Reminders/ })).first().click(); await a.getByRole("button", { name: /Save/ }).first().waitFor(); check("escalation settings open", true); });
},
async ({ a, h, e }) => {
await stage("phone width", async () => {
  for (const u of ["/workspace", "/inbox", "/messages", "/messages?tab=announcements", "/commitments", "/issues", "/updates", "/"]) { await e.goto(base + u); await e.locator("main").first().waitFor(); await e.waitForTimeout(700); const w = await e.evaluate(() => document.documentElement.scrollWidth); check("fits a phone " + u, w <= 390, w); }
});
}
];
const only = process.argv[2]?.split(",").map(Number); await Promise.all(groups.map(async (g, i) => { if (!only || only.includes(i)) await g(await tabs(i)); }));
console.log("page problems", problems.length, [...new Set(problems)].join("\n")); console.log(results.filter(Boolean).length + "/" + results.length); await browser.close(); if (problems.length || !results.every(Boolean)) process.exitCode = 1;
