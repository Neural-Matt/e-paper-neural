import { chromium } from "playwright-core";
const base = process.env.E2E_URL ?? "http://localhost:3100", PW = "correct horse battery", stamp = Date.now().toString(36);
const browser = await chromium.launch({ channel: "chrome", headless: true });
const results = [], problems = [];
const check = (n, ok, x = "") => { results.push(!!ok); console.log(ok ? "PASS" : "FAIL", n, x); };
const stage = async (n, fn) => { try { await fn(); } catch (e) { check(n, false, e.message.split("\n").slice(0, 5).join(" | ")); } };
async function person(name) {
  const p = await (await browser.newContext({ viewport: { width: 1360, height: 900 } })).newPage(); p.setDefaultTimeout(25000);
  p.on("pageerror", (e) => problems.push(name + ": " + e.message.slice(0, 200))); p.on("response", (r) => { if (r.status() >= 500) problems.push(name + ": " + r.status() + " " + r.url()); }); p.on("dialog", (d) => d.accept());
  return p;
}
const call = async (p, path, data, method = "post") => { const r = await p.context().request[method](base + path, { data, headers: { origin: base } }); const j = await r.json(); if (!r.ok()) throw new Error(path + " " + j.error); return j; };
const mail = (n) => `${n}-${stamp}@example.test`, login = (p, n) => call(p, "/api/auth/sign-in/email", { email: mail(n), password: PW });
const file = process.env.E2E_KPI_FILE ?? "kpis.xlsx", a = await person("alice"), e = await person("emma"), pick = (p) => p.getByLabel("Excel (.xlsx) or CSV file").setInputFiles(file);
await stage("setup", async () => {
  await call(a, "/api/v1/onboarding", { kind: "create", requireMfa: false, setupCode: "local-setup-code", organisation: "KPI " + stamp, name: "Alice", email: mail("alice"), password: PW }); await login(a, "alice");
  const inv = await call(a, "/api/v1/invitations", { email: mail("emma"), name: "Emma", role: "employee" }); await call(e, "/api/v1/onboarding", { kind: "accept", token: inv.token ?? inv.link.split(/[/=#]/).pop(), password: PW }); await login(e, "emma");
});
await stage("import", async () => {
  await a.goto(base + "/kpis"); await a.getByRole("button", { name: "Import from Excel" }).click();
  const link = a.getByRole("link", { name: "Excel template" }), got = await a.context().request.get(base + (await link.getAttribute("href"))); check("the template downloads", got.ok() && (await got.body()).subarray(0, 2).toString() === "PK");
  await pick(a); await a.getByText("This is what will be saved:").waitFor();
  check("the wrong row is named", await a.getByText("KPIs, row 5:").isVisible()); check("a preview saves nothing", (await (await a.context().request.get(base + "/api/v1/kpis")).json()).kpis.length === 0);
  await a.setViewportSize({ width: 390, height: 844 }); await a.waitForTimeout(300); check("it fits a phone", await a.evaluate(() => document.documentElement.scrollWidth <= 391)); if (process.env.SHOW) await a.screenshot({ path: "kpi-phone.png" }); await a.setViewportSize({ width: 1360, height: 900 });
  if (process.env.SHOW) await a.screenshot({ path: "kpi-preview.png" });
  await a.getByRole("button", { name: "Save 6 changes" }).click(); await a.getByText("Saved.", { exact: true }).waitFor(); await a.getByRole("button", { name: "Close" }).last().click();
  await a.getByRole("link", { name: "Collection rate" }).waitFor(); check("KPIs appear under their departments", (await a.getByRole("heading", { name: "Finance" }).count()) > 0 && (await a.getByRole("heading", { name: "Operations" }).count()) > 0);
  check("with the latest figure", await a.getByText("96.5%").first().isVisible()); if (process.env.SHOW) await a.screenshot({ path: "kpi-list.png" });
  await a.getByRole("button", { name: "Import from Excel" }).click(); await pick(a); await a.getByText("There is nothing new to save in this file.").waitFor(); check("the same file again changes nothing", true);
  await a.goto(base + "/departments"); await a.getByRole("link", { name: /^Finance.*1 on target/ }).click(); await a.getByRole("link", { name: /Collection rate On target.*Better by 8.5%/ }).waitFor(); check("the department page shows the rating and trend", true); if (process.env.SHOW) await a.screenshot({ path: "kpi-departments.png" });
});
await stage("permission", async () => {
  await e.goto(base + "/kpis"); await e.getByRole("heading", { name: "KPIs and scorecards" }).waitFor(); check("an employee has no import button", !(await e.getByRole("button", { name: "Import from Excel" }).count()));
  const r = await e.context().request.post(base + "/api/v1/kpis/import", { data: { preview: true, kpis: [] }, headers: { origin: base } }); check("and is refused by the server", r.status() === 403);
});
console.log(`${results.filter(Boolean).length}/${results.length}`, "errors:", problems.length, problems); await browser.close(); if (problems.length || !results.every(Boolean)) process.exitCode = 1;
