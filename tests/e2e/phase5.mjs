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

const a = await person("alice"), c = await person("carol"), mail = (n) => `${n}-${stamp}@example.test`; for (const p of [a, c]) p.setDefaultTimeout(15000);
const month = (n) => { const d = new Date(); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - n, 1)).toISOString().slice(0, 10); };
await stage("setup", async () => {
  await call(a, "/api/v1/onboarding", { kind: "create", requireMfa: false, setupCode: "local-setup-code", organisation: "Phase5 " + stamp, name: "Alice", email: mail("alice"), password: PW }); await call(a, "/api/auth/sign-in/email", { email: mail("alice"), password: PW });
  const inv = await call(a, "/api/v1/invitations", { email: mail("carol"), name: "Carol", role: "ceo" }), token = (inv.token ?? inv.link.split("/").pop()).replace(/^.*[=#]/, ""); await call(c, "/api/v1/onboarding", { kind: "accept", token, password: PW }); await call(c, "/api/auth/sign-in/email", { email: mail("carol"), password: PW });
  const k = await call(c, "/api/v1/kpis", { name: "Calls answered", unit: "%", frequency: "monthly", direction: "higher", target: 90, amber: 80, department: "Operations" }); let i = 8; for (const value of [92, 91, 88, 85, 79, 74, 70, 61]) await call(c, "/api/v1/kpis/readings", { kpiId: k.id, date: month(i--), value });
  await call(c, "/api/v1/contracts", { ref: "C-9", client: "Acme Ltd", title: "Support", currency: "ZMW", startDate: "2025-01-01", endDate: day(100), noticeDays: 60, kpiIds: [k.id] });
  await call(c, "/api/v1/records", { collection: "receivables", data: { id: "r1", account: "Acme", amount: 90000, dueDate: day(-70), owner: "Carol", status: "Overdue" } }, "put");
  await call(c, "/api/v1/trackers", { tracker: { name: "Leads", description: "", keyField: "code", rules: [], widgets: [], audience: "private", fields: [{ key: "code", label: "Code", type: "text", required: true }, { key: "value", label: "Value", type: "number" }] } }); check("set up", true);
});
await stage("F command centre", async () => {
  await c.goto(base + "/"); const box = c.getByRole("region", { name: "My cockpit" }); await box.getByRole("heading", { name: /Acme.*poor performance, unpaid invoices and a renewal decision/ }).waitFor(); check("links performance, money and renewal", true); await box.getByText(/Evidence: \d+ records/).first().click(); check("suggests a step", (await box.getByText(/single recovery plan with Acme/).count()) > 0);
  await box.getByRole("button", { name: "Everything", exact: true }).click(); check("urgent items listed", (await box.getByRole("button", { name: /Urgent intervention \([1-9]/ }).count()) === 1);
  await box.getByRole("button", { name: "Choose panels" }).click(); await box.getByRole("checkbox", { name: "Key counts" }).uncheck(); await c.reload(); await box.getByRole("button", { name: "Choose panels" }).waitFor(); check("panel choice is kept", (await box.getByRole("group", { name: "Key counts" }).count()) === 0);
});
await stage("ask", async () => {
  await c.goto(base + "/ask-titan?q=" + encodeURIComponent("Which clients are at risk of non-renewal?")); await c.getByText("Written by fixed rules", { exact: true }).waitFor(); check("answers with sources", (await c.getByText(/Sources \(\d+\)/).count()) === 1 && (await c.getByText(/Acme/).count()) > 0); check("no invented confidence", (await c.getByText(/Confidence \d/).count()) === 0);
});
await stage("department", async () => { await c.goto(base + "/departments"); await c.getByRole("main").getByRole("link", { name: /Operations/ }).click(); await c.getByText("Open items (").waitFor(); check("department shows its KPI", (await c.getByText(/Worse by 9%/).count()) === 1); });
await stage("briefs", async () => {
  await c.goto(base + "/briefs"); await c.getByText("Schedules", { exact: true }).click(); await c.getByRole("button", { name: "New schedule" }).click(); await c.getByLabel("Name").fill("Morning brief"); await c.getByLabel("How often").selectOption("daily"); await c.getByLabel("Time").fill("23:59"); await c.getByRole("button", { name: "Create schedule" }).click(); await c.getByRole("button", { name: "Make one now" }).click(); await c.getByRole("button", { name: "Print or save as PDF" }).waitFor(); check("brief made and opened", (await c.getByText(/Acme/).count()) > 0);
  const id = (await get(c, "/api/v1/briefs")).editions[0].id; check("nobody else can open it", (await a.context().request.get(base + "/api/v1/briefs?id=" + id)).status() === 404);
  await c.getByRole("button", { name: "Share with staff" }).click(); await c.getByLabel("Alice").check(); await c.getByRole("button", { name: "Save sharing" }).click(); await c.waitForTimeout(1200); await a.goto(base + "/briefs?id=" + id); await a.getByText(/Acme/).first().waitFor(); check("shared brief opens", true);
});
await stage("forecasts", async () => {
  await c.goto(base + "/forecasts"); await c.getByLabel("KPI", { exact: true }).selectOption({ label: "Calls answered (Operations)" }); await c.getByText(/Straight-line trend/).first().waitFor(); await c.waitForTimeout(600); check("forecast with its method", true);
  await c.getByText("Scenarios", { exact: true }).click(); await c.getByRole("button", { name: "New scenario" }).click(); await c.getByLabel("Name", { exact: true }).fill("Next year"); await c.getByLabel("Cash at the start").fill("1000"); const lines = c.getByLabel("Line name"); if (!(await lines.count())) await c.getByRole("button", { name: "Add line" }).click(); await lines.first().fill("Pay"); await c.getByLabel("Type").first().selectOption("cost"); await c.getByLabel("Amount each month").first().fill("400"); await c.getByRole("button", { name: "Create scenario" }).click(); await c.getByText(/Next year/).first().waitFor(); if (!(await c.getByLabel(/What-if change for Pay/).count())) await c.getByText("Next year").first().click(); await c.getByLabel(/What-if change for Pay/).waitFor(); check("scenario saved and compared", (await c.getByText(/[Mm]onth 3|3 months/).count()) > 0);
});
await stage("connections", async () => {
  await c.goto(base + "/connections"); await c.getByRole("button", { name: "New connection" }).click(); await c.getByLabel("Name", { exact: true }).fill("CRM"); await c.getByLabel("Type").selectOption("webhook"); await c.getByLabel("Tracker", { exact: true }).selectOption({ label: "Leads" }); await c.getByLabel(/Source column for Code/).fill("id"); await c.getByLabel(/Source column for Value/).fill("amount"); await c.getByRole("button", { name: "Create connection" }).click(); const panel = c.getByRole("region", { name: "New webhook token" }); await panel.waitFor(); const [address, token] = await panel.locator(".font-mono").allTextContents();
  const post = (t, data) => a.context().request.post(address, { headers: { authorization: "Bearer " + t }, data }); check("wrong token refused", (await post("x".repeat(40), [{ id: "1" }])).status() === 401); const r = await (await post(token, [{ id: "1", amount: 5 }, { id: "2", amount: "lots" }])).json(); check("good row stored, bad row rejected", r.created === 1 && r.rejected === 1, JSON.stringify(r)); await c.reload(); await c.getByText("50%", { exact: false }).first().waitFor(); check("screen shows the real result", true);
});
await stage("phone width", async () => { const m = await c.context().newPage(); await m.setViewportSize({ width: 390, height: 844 }); for (const u of ["/", "/ask-titan", "/departments?name=Operations", "/briefs", "/forecasts", "/connections"]) { await m.goto(base + u); await m.locator("main").first().waitFor(); await m.waitForTimeout(900); const w = await m.evaluate(() => document.documentElement.scrollWidth); check("fits a phone " + u, w <= 390, w); } });
console.log("page problems", problems.length, [...new Set(problems)].join("\n")); console.log(results.filter(Boolean).length + "/" + results.length); await browser.close(); if (problems.length || !results.every(Boolean)) process.exitCode = 1;
