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

const a = await person("alice"), ceo = await person("ceo"), md = await person("md"), em = await person("em");
const mail = (n) => `${n}-${stamp}@example.test`, only = process.argv[2]; let ids = {};
const join = async (page, n, name, role) => { const inv = await call(a, "/api/v1/invitations", { email: mail(n), name, role }), token = (inv.token ?? inv.link.split("/").pop()).replace(/^.*[=#]/, ""); await call(page, "/api/v1/onboarding", { kind: "accept", token, password: PW }); await call(page, "/api/auth/sign-in/email", { email: mail(n), password: PW }).catch(async () => { await page.waitForTimeout(11000); await call(page, "/api/auth/sign-in/email", { email: mail(n), password: PW }); }); };
await stage("setup", async () => {
  await call(a, "/api/v1/onboarding", { kind: "create", requireMfa: false, setupCode: "local-setup-code", organisation: "Phase4 " + stamp, name: "Alice", email: mail("alice"), password: PW }); await call(a, "/api/auth/sign-in/email", { email: mail("alice"), password: PW });
  await join(ceo, "carol", "Carol", "ceo"); await join(md, "mia", "Mia", "managing_director"); await join(em, "emma", "Emma", "employee");
  const w = await get(a, "/api/v1/workspace"); ids = Object.fromEntries(w.members.map((m) => [m.name, m.id])); check("set up", Boolean(ids.Carol && ids.Mia && ids.Emma), JSON.stringify(ids));
});
for (const [k, p] of Object.entries({ a, ceo, md, em })) { p.setDefaultTimeout(15000); P[k] = p; }
if (!only || only === "flow") await stage("H approvals and delegation", async () => {
  await call(a, "/api/v1/workflows", { workflow: { name: "Spend", description: "", currency: "ZMW", active: true, amountField: "cost", trigger: { kind: "request" }, fields: [{ key: "item", label: "Item", type: "text", required: true }, { key: "cost", label: "Cost", type: "currency", required: true }], steps: [{ type: "approval", name: "CEO approval", approvers: [{ kind: "member", id: ids.Carol }] }, { type: "commitment", name: "Order", title: "Order [Item]", owner: { kind: "requester" }, days: 3 }] } });
  const ask = async (item, cost) => { await em.goto(base + "/approvals?tab=mine"); if (!(await em.getByRole("button", { name: "Spend", exact: true }).count())) await em.getByRole("navigation", { name: "Approval views" }).getByText(/My requests/).click(); await em.getByRole("button", { name: "Spend", exact: true }).click(); await dlg(em).getByLabel("Item").fill(item); await dlg(em).getByLabel("Cost").fill(cost); await dlg(em).getByRole("button", { name: "Send request" }).click(); await em.getByText(/Sent REQ|Sent /).first().waitFor(); };
  await ask("Chairs", "900"); check("employee sends a request", true);
  await md.goto(base + "/approvals"); await md.waitForTimeout(1500); check("nothing for the deputy before delegation", (await md.getByRole("link", { name: "Spend" }).count()) === 0);
  await ceo.goto(base + "/approvals"); await ceo.getByRole("navigation", { name: "Approval views" }).getByText(/Deleg/).click(); await ceo.getByLabel("To", { exact: true }).selectOption({ label: "Mia" }); await ceo.getByLabel("From", { exact: true }).fill(day(0)); await ceo.getByLabel("Until", { exact: true }).fill(day(5)); await ceo.getByLabel("Reason").fill("Annual leave"); await ceo.locator("details:has(input[type=number]) > summary").first().click(); await ceo.getByLabel(/Amount limit/).fill("1000"); await ceo.getByRole("button", { name: "Hand over" }).click(); await ceo.getByRole("button", { name: "End now" }).waitFor(); check("CEO delegates with a limit and end date", true);
  await ask("Desk", "5000");
  await md.reload(); await md.getByText("On behalf of Carol").first().waitFor(); check("deputy sees only requests within the limit", (await md.getByText("On behalf of Carol").count()) === 1); await md.getByRole("link", { name: "Spend" }).first().click(); await dlg(md).getByRole("button", { name: "Approve", exact: true }).click(); await md.waitForTimeout(1500);
  const all = (await get(em, "/api/v1/requests")).requests; check("approved, and the limit held", all.map((r) => r.status + r.amount).sort().join() === "approved900,open5000" || all.some((r) => r.amount === 900 && r.status !== "open") && all.some((r) => r.amount === 5000 && r.status === "open"), all.map((r) => r.status + r.amount).join());
  await em.goto(base + "/commitments"); await em.getByText("Order Chairs").first().waitFor(); check("approval created the commitment", true);
  await ceo.reload(); await ceo.getByRole("navigation", { name: "Approval views" }).getByText(/Deleg/).click(); ceo.once("dialog", (d) => d.accept()); await ceo.getByRole("button", { name: "End now" }).click(); await ceo.waitForTimeout(1500); await md.goto(base + "/approvals"); await md.waitForTimeout(1500); check("authority ends when withdrawn", (await md.getByText("On behalf of Carol").count()) === 0);
  await a.goto(base + "/approvals"); await a.getByRole("navigation", { name: "Approval views" }).getByText(/Workflows/).click(); await a.getByRole("button", { name: "Change", exact: true }).first().click(); await a.getByRole("button", { name: "Add approval" }).waitFor(); check("builder opens a saved workflow", (await a.getByLabel("Step name").first().inputValue()) === "CEO approval");
});
if (!only || only === "rest") {
  await stage("meeting", async () => {
    const { id } = await call(ceo, "/api/v1/meetings", { title: "Exco", startsAt: new Date().toISOString(), people: [ids.Mia] }); await ceo.goto(base + "/meetings?id=" + id); await ceo.getByRole("button", { name: "Take notes now" }).or(ceo.getByLabel("General notes")).first().waitFor(); if (await ceo.getByRole("button", { name: "Take notes now" }).count()) await ceo.getByRole("button", { name: "Take notes now" }).click();
    await ceo.getByRole("button", { name: "Add item" }).click(); await ceo.getByLabel("Item 1", { exact: true }).fill("Budget"); await ceo.getByLabel("General notes").fill("Agreed the budget"); await ceo.getByRole("button", { name: "Save", exact: true }).click(); await ceo.getByLabel("Who approves the minutes").waitFor(); check("notes saved", true);
    await ceo.getByLabel("What has to be done").fill("Send the budget"); await ceo.getByLabel("Who does it").selectOption({ label: "Emma" }); await ceo.getByLabel("Due date").fill(day(3)); await ceo.getByLabel("Due date").locator("xpath=ancestor::form").getByRole("button").last().click(); await ceo.getByText("Send the budget").first().waitFor(); check("action becomes a commitment", (await get(em, "/api/v1/commitments")).commitments.some((c) => c.data.title === "Send the budget"));
    await ceo.getByLabel("Who approves the minutes").selectOption({ label: "Mia" }); ceo.once("dialog", (d) => d.accept()); await ceo.getByRole("button", { name: "Send minutes for approval" }).click(); await md.goto(base + "/meetings?id=" + id); await md.getByRole("button", { name: "Approve minutes" }).click(); await md.getByText(/Minutes approved/).first().waitFor(); check("late-chosen approver approves the minutes", true);
    await a.goto(base + "/meetings?id=" + id); await a.waitForTimeout(1500); check("administrator cannot open a private meeting", (await a.getByText("Agreed the budget").count()) === 0 && (await a.getByRole("heading", { name: "Exco" }).count()) === 0);
  });
  await stage("strategy", async () => {
    await ceo.goto(base + "/strategy"); await ceo.getByRole("button", { name: "Add item" }).click(); const d = dlg(ceo); await d.getByLabel("Title").fill("Grow revenue"); await d.getByLabel("Kind").selectOption("objective"); await d.getByRole("button", { name: "Save", exact: true }).click(); await ceo.getByText("Grow revenue").first().waitFor(); check("objective added", true); const [s] = (await get(ceo, "/api/v1/strategy")).items ?? (await get(ceo, "/api/v1/strategy")).strategy; await ceo.goto(base + "/strategy?id=" + s.id); await ceo.getByRole("button", { name: "Review", exact: true }).click(); await ceo.getByLabel("Status now").selectOption("at_risk"); await ceo.getByLabel("What the review found").fill("Behind plan"); await ceo.getByRole("button", { name: "Record review" }).click(); await ceo.getByText("Behind plan").first().waitFor(); check("review recorded", true);
  });
  await stage("knowledge and search", async () => {
    await ceo.goto(base + "/knowledge"); await ceo.getByRole("main").getByRole("button", { name: /document/i }).first().click(); await ceo.getByLabel("Title").fill("Travel policy"); await ceo.getByLabel("Text", { exact: true }).fill("# Flights\nBook economy class on flights under six hours."); await ceo.getByLabel("Who approves it").selectOption({ label: "Mia" }); await ceo.getByRole("button", { name: "Save and send for approval" }).click(); await ceo.waitForTimeout(1500);
    check("draft hidden from staff", !(await get(em, "/api/v1/documents")).documents.length); const doc = (await get(md, "/api/v1/documents")).documents[0]; await md.goto(base + "/knowledge?id=" + doc.id); await md.getByRole("button", { name: /^Approve/ }).click(); await md.waitForTimeout(1500); await em.goto(base + "/knowledge?id=" + doc.id); await em.getByText("Book economy class").first().waitFor(); check("staff read the approved text", true);
    await em.keyboard.press("Control+k"); await em.keyboard.type("economy class", { delay: 20 }); await em.getByRole("dialog").getByText(/Travel policy/).first().waitFor(); check("search finds document text", (await em.getByRole("dialog").getByText(/Travel policy/).count()) > 0);
  });
  await stage("phone width", async () => { const m = await ceo.context().newPage(); await m.setViewportSize({ width: 390, height: 844 }); for (const u of ["/approvals", "/approvals?tab=delegation", "/meetings", "/strategy", "/knowledge", "/departments", "/ask-titan", "/"]) { await m.goto(base + u); await m.locator("main").first().waitFor(); await m.waitForTimeout(900); const w = await m.evaluate(() => document.documentElement.scrollWidth); check("fits a phone " + u, w <= 390, w); } });
}
console.log("page problems", problems.length, [...new Set(problems)].join("\n")); console.log(results.filter(Boolean).length + "/" + results.length); await browser.close(); if (problems.length || !results.every(Boolean)) process.exitCode = 1;
