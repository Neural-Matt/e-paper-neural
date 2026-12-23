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

const a = await person("alice"), c = await person("client", { width: 390, height: 844 });
const mail = (n) => `${n}-${stamp}@example.test`, month = new Date().toISOString().slice(0, 7);
const cron = () => a.context().request.get(base + "/api/cron/tick", { headers: { authorization: "Bearer local-cron-secret-123" } });
await stage("setup", async () => {
  await call(a, "/api/v1/onboarding", { kind: "create", requireMfa: false, setupCode: "local-setup-code", organisation: "Phase3 " + stamp, name: "Alice", email: mail("alice"), password: PW }); await call(a, "/api/auth/sign-in/email", { email: mail("alice"), password: PW });
  const inv = await call(a, "/api/v1/invitations", { email: mail("cleo"), name: "Cleo", role: "partner" }), token = inv.token ?? new URL(inv.link).searchParams.get("token") ?? inv.link.split("/").pop().replace(/^.*[=#]/, "");
  await call(c, "/api/v1/onboarding", { kind: "accept", token, password: PW }); await call(c, "/api/auth/sign-in/email", { email: mail("cleo"), password: PW }); check("set up", true);
});
const tracker = async () => {
  const p = P.t = await a.context().newPage(); p.setDefaultTimeout(15000); p.on("pageerror", (e) => problems.push("t: " + e.message.slice(0, 200)));
  await stage("E import", async () => {
    await p.goto(base + "/trackers"); await p.getByRole("button", { name: "New tracker" }).click(); await p.getByRole("group", { name: "Start" }).getByRole("button", { name: /file|excel/i }).click();
    await p.locator("input[type=file]").setInputFiles(new URL("receivables.xlsx", import.meta.url).pathname.replace(/^\/([A-Z]:)/, "$1")); await p.getByLabel("Name of column 1").waitFor();
    check("columns recognised", (await p.getByLabel("Type of Invoiced").inputValue()) === "number" && (await p.getByLabel("Type of Due").inputValue()) === "date", await p.getByLabel("Type of Due").inputValue());
    await p.getByLabel("Column that identifies each row (optional)").selectOption({ label: "Client" }); await p.getByLabel("Tracker name").fill("Receivables"); await p.getByRole("button", { name: "Import 3 rows" }).click();
    await p.getByRole("button", { name: "Open it" }).or(p.getByRole("heading", { name: "Receivables" })).first().waitFor(); if (await p.getByRole("button", { name: "Open it" }).count()) await p.getByRole("button", { name: "Open it" }).click();
    await p.getByRole("button", { name: "Design" }).waitFor(); const id = new URL(p.url()).searchParams.get("id"); const t = await get(p, "/api/v1/trackers?id=" + id);
    check("Excel dates keep their day", t.rows[0].data.due === "2026-11-30" || Object.values(t.rows[0].data).includes("2026-11-30"), JSON.stringify(t.rows[0].data));
    await p.getByRole("button", { name: "Design" }).click(); await p.getByRole("button", { name: /Add (a )?column/ }).click();
    const names = p.getByRole("textbox", { name: /name|column/i });
    P.id = id; P.t0 = t;
  });
  await stage("E calculate and chart", async () => {
    const { tracker: d } = await get(p, "/api/v1/trackers?id=" + P.id), k = (l) => d.fields.find((f) => f.label === l).key;
    await call(p, "/api/v1/trackers", { id: P.id, version: d.version, tracker: { name: d.name, description: "", keyField: d.keyField, rules: [{ field: "left", op: "above", value: "100", colour: "critical" }], audience: "private", fields: [...d.fields, { key: "left", label: "Outstanding", type: "formula", formula: "[Invoiced] - [Paid]" }], widgets: [{ id: "w1", title: "Total outstanding", type: "number", measure: "sum", field: "left" }, { id: "w2", title: "By client", type: "bar", measure: "sum", field: "left", groupBy: k("Client") }] } }, "patch");
    await p.reload(); await p.getByRole("group", { name: "View" }).getByRole("button", { name: "Dashboard" }).click(); await p.getByText("Total outstanding").waitFor(); await p.getByText("750", { exact: true }).first().waitFor(); check("dashboard shows the calculated total", true); check("left-out row is named", (await p.getByText(/1 row.*(no value|blank)/i).count()) > 0);
    const kpi = await call(p, "/api/v1/kpis", { name: "Outstanding", frequency: "monthly", direction: "lower", target: 100, amber: 500, trackerId: P.id, trackerMeasure: { measure: "sum", field: "left" } });
    await p.getByRole("group", { name: "View" }).getByRole("button", { name: "Table" }).click(); await p.getByRole("button", { name: /Acme/ }).first().click(); await dlg(p).getByLabel("Paid").fill("900"); await dlg(p).getByRole("button", { name: "Save", exact: true }).click(); await dlg(p).waitFor({ state: "detached" });
    await p.getByRole("group", { name: "View" }).getByRole("button", { name: "Dashboard" }).click(); await p.getByText("100", { exact: true }).first().waitFor(); check("dashboard follows an edited row", true);
    await cron(); await p.goto(base + "/kpis?id=" + kpi.id); await p.getByText("On target").first().waitFor(); check("KPI follows the tracker", true);
    const [dl] = await (async () => { await p.goto(base + "/trackers?id=" + P.id); const w = p.waitForEvent("download"); await p.getByRole("button", { name: /Export.*Excel|Excel/ }).click(); return [await w]; })(); check("Excel export downloads", /xlsx$/.test(dl.suggestedFilename()), dl.suggestedFilename());
  });
};
const contract = async () => {
  const p = P.c = await a.context().newPage(); p.setDefaultTimeout(15000); p.on("pageerror", (e) => problems.push("c: " + e.message.slice(0, 200)));
  await stage("contract", async () => {
    await p.goto(base + "/contracts"); await p.getByRole("button", { name: /New contract/ }).click(); const d = dlg(p);
    await d.getByLabel("Client", { exact: true }).fill("Acme"); await d.getByLabel("Title").fill("Support"); await d.getByLabel("Reference").fill("C-1"); await d.getByLabel("Start date").fill(month + "-01"); await d.getByLabel("End date").fill(day(60)); await d.getByLabel("Value").fill("12000");
    const more = d.getByText("More options"); if (await more.count()) await more.first().click(); await d.getByRole("group", { name: "Client users" }).getByLabel("Cleo").check(); await d.getByRole("button", { name: "Create contract" }).click();
    await p.getByText("Month by month").waitFor(); check("contract created", true);
    const id = (await get(p, "/api/v1/contracts")).contracts[0].id;
    await p.getByRole("button", { name: /Record delivery/ }).first().click(); await p.getByLabel("Month", { exact: true }).fill(month); await p.getByLabel(/Contract amount for the month/).fill("1000"); await p.getByLabel("Quantity delivered").fill("95"); await p.getByRole("button", { name: "Save", exact: true }).click(); await p.getByText("Delivery not verified").first().waitFor(); check("unverified delivery is pointed out", true);
    await call(p, "/api/v1/contracts/periods", { action: "money", contractId: id, period: month, earned: 900, invoiced: 1000, invoiceDue: day(-1), paid: 400 }); await p.reload(); await p.getByText(/Invoiced more than was earned/).first().waitFor(); check("money mismatch is pointed out", true);
    const pack = await call(p, "/api/v1/contracts/packs", { action: "prepare", contractId: id, title: "December review", from: month, to: month, summary: "All well" });
    await c.goto(base + "/client-reports"); await c.waitForTimeout(1500); check("client sees nothing before it is shared", (await c.getByText("December review").count()) === 0);
    await call(p, "/api/v1/contracts/packs", { action: "publish", packId: pack.id }); await c.reload(); await c.getByText("December review").first().click(); await c.getByText("All well").waitFor(); check("client sees the shared report", true);
    check("client cannot reach contracts, KPIs or trackers", !(await get(c, "/api/v1/contracts")).contracts.length && !(await get(c, "/api/v1/kpis")).kpis.length && !(await get(c, "/api/v1/trackers")).trackers.length);
    const w = await c.evaluate(() => document.documentElement.scrollWidth); check("client report fits a phone", w <= 390, w);
  });
};
const only = process.argv[2]; if (only !== "contract") await tracker(); if (only !== "tracker") await contract(); if (only) { console.log("page problems", problems.length, problems.join()); console.log(results.filter(Boolean).length + "/" + results.length); await browser.close(); process.exit(); }
await stage("phone width", async () => { const m = await a.context().newPage(); await m.setViewportSize({ width: 390, height: 844 }); for (const u of ["/trackers", "/trackers?id=" + P.id, "/kpis", "/kpis?view=scorecards", "/contracts"]) { await m.goto(base + u); await m.locator("main").first().waitFor(); await m.waitForTimeout(900); const w = await m.evaluate(() => document.documentElement.scrollWidth); check("fits a phone " + u.slice(0, 14), w <= 390, w); } });
console.log("page problems", problems.length, [...new Set(problems)].join("\n")); console.log(results.filter(Boolean).length + "/" + results.length); await browser.close(); if (problems.length || !results.every(Boolean)) process.exitCode = 1;
