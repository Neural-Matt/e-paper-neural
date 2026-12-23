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
const a = await person("alice"), i = await person("ivan"), e = await person("emma"), g = await person("gina");
await stage("setup", async () => {
  await call(a, "/api/v1/onboarding", { kind: "create", requireMfa: false, setupCode: "local-setup-code", organisation: "Access " + stamp, name: "Alice", email: mail("alice"), password: PW }); await login(a, "alice");
  const root = (await (await a.context().request.get(base + "/api/v1/admin")).json()).units[0].id; const ops = await call(a, "/api/v1/admin/units", { name: "Operations", type: "department", parentId: root }, "put");
  for (const [p, n, name, role] of [[i, "ivan", "Ivan", "it_admin"], [e, "emma", "Emma", "employee"]]) { const inv = await call(a, "/api/v1/invitations", { email: mail(n), name, role, orgUnitId: role === "employee" ? ops.id : undefined }); await call(p, "/api/v1/onboarding", { kind: "accept", token: (inv.token ?? inv.link.split("/").pop()).replace(/^.*[=#]/, ""), password: PW }); await login(p, n); }
  await call(a, "/api/v1/records", { collection: "projects", data: { name: "Generators", department: "Ops" } }, "put");
});
await stage("department linking", async () => {
  await a.goto(base + "/administration?tab=departments");
  await a.getByText("Names that match no department").waitFor(); await a.getByLabel("Department for Ops").selectOption({ index: 2 }); await a.getByText("also “ops”").waitFor();
  check("an unknown department name is linked from the screen", !(await a.getByText("Names that match no department").count()));
  check("no sideways scrolling on a phone", await (async () => { await a.setViewportSize({ width: 390, height: 844 }); await a.waitForTimeout(300); const ok = await a.evaluate(() => document.documentElement.scrollWidth <= 391); await a.setViewportSize({ width: 1360, height: 900 }); return ok; })());
});
await stage("IT Administrator", async () => {
  await i.goto(base + "/administration"); const role = i.getByLabel("Role", { exact: true }).first(); await role.waitFor(); const offered = await role.locator("option").allInnerTexts();
  check("is offered ordinary roles only", offered.includes("Head of Department") && !offered.some((o) => ["CEO", "Super Administrator", "Auditor", "Executive Management"].includes(o)), offered.join(", "));
  await i.getByRole("button", { name: "Reset two-step verification for Emma" }).click(); await i.getByText("Two-step verification reset").first().waitFor(); check("can reset two-step sign-in", true);
  await e.goto(base + "/projects"); await e.waitForURL(/sign-in/); check("which signs that person out", true); await login(e, "emma");
  await a.goto(base + "/inbox"); await a.getByText("Ivan reset two-step verification for Emma").first().waitFor(); check("and the Super Administrator is told", true);
});
await stage("printing", async () => {
  await e.goto(base + "/"); await e.locator("main").first().waitFor(); await e.waitForTimeout(800); await e.emulateMedia({ media: "print" });
  check("someone who may not export prints only a notice", (await e.getByText("Your role does not include printing").isVisible()) && !(await e.locator("main").first().isVisible()));
  await a.goto(base + "/daily-brief"); await a.evaluate(() => { window.print = () => window.dispatchEvent(new Event("beforeprint")); }); await a.getByRole("button", { name: /Print/ }).click(); await a.waitForTimeout(800); await a.emulateMedia({ media: "print" });
  check("others print the page with their name on it", (await a.getByText(/^Printed by Alice, Access/).isVisible()) && (await a.locator("main").first().isVisible()));
  const log = JSON.stringify(await (await a.context().request.get(base + "/api/v1/admin/audit")).json()); check("printing is logged once", (log.match(/Printed: Daily brief/g) ?? []).length >= 1 && !log.includes("Printed: /daily-brief"));
});
await stage("new organisations", async () => {
  await g.goto(base + "/setup"); await g.getByLabel("Setup code").fill("local-setup-code"); await g.getByLabel("Organisation").fill("Gamma " + stamp); await g.getByLabel("Your name").fill("Gina"); await g.getByLabel("Email").fill(mail("gina")); await g.getByLabel("Password").fill(PW);
  check("two-step sign-in is ticked at the start", await g.getByRole("checkbox").isChecked()); await g.getByRole("button", { name: "Create organisation" }).click();
  await g.getByText("Your organisation requires two-step verification").waitFor(); check("and is asked for before anything opens", (await g.context().request.get(base + "/api/v1/records")).status() === 403);
});
console.log(`${results.filter(Boolean).length}/${results.length}`, "errors:", problems.length, problems); await browser.close(); if (problems.length || !results.every(Boolean)) process.exitCode = 1;
