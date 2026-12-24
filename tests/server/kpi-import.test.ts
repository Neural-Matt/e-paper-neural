import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readKpiFile } from "@/lib/kpi-file";
import type { Database } from "@/server/db";
import { importKpis, kpiImportSchema } from "@/server/kpi-import";
import { listKpis } from "@/server/kpis";
import type { Actor } from "@/server/tenancy";
import { addMember, company, testDb } from "./helpers";

let db: Database, admin: Actor, head: Actor, employee: Actor, outsider: Actor;
const run = (who: Actor, input: object, preview = false) => importKpis(db, who, kpiImportSchema.parse({ preview, ...input }));
const kpi = (row: number, name: string, department: string, extra: object = {}) => ({ row, name, department, unit: "%", direction: "Higher", frequency: "Monthly", target: 95, amber: 85, ...extra });
const units = async (who: Actor) => db.query<{ name: string; parent: string | null; head: string | null }>("select o.name, p.name as parent, m.display_name as head from org_unit o left join org_unit p on p.id = o.parent_id and p.tenant_id = o.tenant_id left join membership m on m.id = o.head_id and m.tenant_id = o.tenant_id where o.tenant_id = $1 and o.type <> 'group' order by o.name", [who.tenantId]);
const counts = (added: number, changed = 0, same = 0) => ({ added, changed, same });

const file = {
  departments: [{ row: 3, name: "Credit Control", parent: "Finance" }, { row: 4, name: "Finance", others: "Accounts, FIN", headEmail: "fay@example.test" }, { row: 5, name: "Operations", others: "Ops", head: "Nobody Here" }],
  kpis: [kpi(3, "Collection rate", "Finance", { ownerEmail: "FAY@example.test", definition: "Money in" }), kpi(4, "Backlog", "Ops", { unit: "", direction: "Lower", frequency: "Weekly", target: "10", amber: 20 }), kpi(5, "Collection rate", "Credit Control", { target: "90%", amber: "80%" })],
  figures: [{ row: 3, name: "Collection rate", department: "Finance", date: "2026-01-31", value: 40, note: "Slow month" }, { row: 4, name: "backlog", department: "ops", date: "2026-01-31", value: 12 }],
};

beforeAll(async () => {
  db = await testDb();
  admin = await company(db, "Alpha", "alice");
  outsider = await company(db, "Beta", "zoe");
  await addMember(db, admin.tenantId, "fay", "employee");
});
afterAll(async () => { await db.close(); });

describe("departments and KPIs from one file", () => {
  it("previews without saving anything", async () => {
    const seen = await run(admin, file, true);
    expect(seen.problems).toEqual([]);
    expect(seen.counts).toEqual({ departments: counts(3), kpis: counts(3), figures: counts(2) });
    expect(await units(admin)).toEqual([]); expect(await listKpis(db, admin)).toEqual([]);
  });
  it("saves the lot, whatever order the departments are in", async () => {
    const made = await run(admin, file);
    expect(made.counts).toEqual({ departments: counts(3), kpis: counts(3), figures: counts(2) });
    expect(made.notes).toEqual([{ sheet: "Departments", row: 5, text: expect.stringContaining("Nobody Here") }]);
    expect(await units(admin)).toEqual([{ name: "Credit Control", parent: "Finance", head: null }, { name: "Finance", parent: "Alpha", head: "fay" }, { name: "Operations", parent: "Alpha", head: null }]);
    const list = await listKpis(db, admin);
    expect(list.map((k) => [k.name, k.department, k.target, k.owner]).sort()).toEqual([["Backlog", "Operations", 10, null], ["Collection rate", "Credit Control", 90, null], ["Collection rate", "Finance", 95, "fay"]]);
    expect(list.find((k) => k.name === "Backlog")!.readings).toMatchObject([{ period: "2026-01-26", value: 12 }]);
    expect(await db.query("select 1 from notification where tenant_id = $1 and kind = 'kpi_red'", [admin.tenantId])).toHaveLength(0);
  });
  it("changes nothing when the same file is imported again, and only what differs after an edit", async () => {
    expect((await run(admin, file)).counts).toEqual({ departments: counts(0, 0, 3), kpis: counts(0, 0, 3), figures: counts(0, 0, 2) });
    const edited = await run(admin, { kpis: [kpi(3, "collection rate", "Accounts", { target: 97 })], figures: [{ row: 3, name: "Collection rate", department: "Finance", date: "2026-01-15", value: 41 }] });
    expect(edited.counts).toMatchObject({ kpis: counts(0, 1), figures: counts(0, 1) });
    const [k] = (await listKpis(db, admin)).filter((x) => x.department === "Finance");
    // Blank cells leave what is already there.
    expect(k).toMatchObject({ name: "Collection rate", target: 97, definition: "Money in", owner: "fay" });
    expect(k.readings).toMatchObject([{ value: 41, note: "Slow month" }]);
  });
  it("leaves out bad rows, says why, and still saves the good ones", async () => {
    const made = await run(admin, {
      departments: [{ row: 3, name: "Alpha" }, { row: 4, name: "Loop A", parent: "Loop B" }, { row: 5, name: "Loop B", parent: "Loop A" }, { row: 6, name: "HR", others: "Ops, People" }],
      kpis: [kpi(3, "Good", "People"), kpi(4, "Good", "HR"), kpi(5, "Wrong side", "HR", { amber: 99 }), kpi(6, "Nowhere", "Sales"), kpi(7, "Words", "HR", { target: "lots" }), kpi(8, "No way", "HR", { direction: "" }), kpi(9, "Fraction", "HR", { target: 0.95, amber: 0.8 })],
      figures: [{ row: 3, name: "Good", date: "2999-01-01", value: 1 }, { row: 4, name: "Collection rate", date: "2026-02-28", value: 1 }, { row: 5, name: "Good", date: "2026-02-28", value: 90 }, { row: 6, name: "Good", date: "2026-02-01", value: 91 }, { row: 7, name: "Wrong side", date: "2026-02-01", value: 91 }],
    });
    expect(made.counts).toEqual({ departments: counts(1), kpis: counts(2), figures: counts(1) });
    expect(made.problems.map((p) => `${p.sheet} ${p.row}`)).toEqual(["Departments 3", "Departments 4", "Departments 5", "KPIs 4", "KPIs 5", "KPIs 6", "KPIs 7", "KPIs 8", "Past figures 3", "Past figures 4", "Past figures 6", "Past figures 7"]);
    expect(made.notes.map((n) => n.text)).toEqual([expect.stringContaining("already belongs to Operations"), expect.stringContaining("type 95")]);
  });
  it("will not change how often a KPI is measured once it has figures", async () => {
    expect((await run(admin, { kpis: [kpi(3, "Collection rate", "Finance", { frequency: "Weekly", target: 97 })] })).problems[0].text).toContain("already has monthly figures");
  });
});

describe("who may import", () => {
  it("keeps to each person's own department, and stops others", async () => {
    head = await addMember(db, admin.tenantId, "hugo", "head_of_department", "Operations");
    employee = await addMember(db, admin.tenantId, "emma", "employee", "Operations");
    await expect(run(employee, file)).rejects.toMatchObject({ status: 403 });
    const mayImport = { ...head, permissions: { ...head.permissions, capabilities: [...new Set([...head.permissions.capabilities, "data.import" as const])] } };
    const made = await run(mayImport, { departments: [{ row: 3, name: "Brand new" }, { row: 4, name: "Finance", headEmail: "hugo@example.test" }], kpis: [kpi(3, "Mine", "Ops"), kpi(4, "Theirs", "Finance"), kpi(5, "Collection rate", "Finance", { target: 1, amber: 1 })], figures: [{ row: 3, name: "Collection rate", department: "Finance", date: "2026-03-31", value: 1 }] });
    expect(made.counts).toMatchObject({ departments: counts(0, 0, 1), kpis: counts(1), figures: counts(0) });
    expect(made.problems.map((p) => `${p.sheet} ${p.row}`)).toEqual(["Departments 3", "KPIs 4", "KPIs 5", "Past figures 3"]);
    expect((await units(admin)).find((u) => u.name === "Finance")!.head).toBe("fay");
  });
  it("never touches another organisation", async () => {
    expect(await units(outsider)).toEqual([]); expect(await listKpis(db, outsider)).toEqual([]);
  });
});

describe("reading the file", () => {
  it("finds the lists by their headings and skips examples and empty rows", () => {
    const found = readKpiFile([
      { name: "Start here", rows: [["Departments and KPIs for Titan"], ["1. Departments", "List each department once"]] },
      { name: "Renamed", rows: [["Department", "Short or other names", "Part of (if it sits inside another)", "Head of department", "Head's email"], ["Example: Finance", "FIN", null, null, null], ["Finance", "Accounts", null, null, null], [null, " ", null, null, null]] },
      { name: "KPIs", rows: [["KPI name", "Department", "Unit", "Better when", "How often", "Target", "Amber limit", "Owner", "Owner's email", "What it measures", "How it is worked out", "Where the figure comes from", "Check"], [null, null, null, null, null, null, null, null, null, null, null, null, "Example"], ["Rate", "Finance", "%", "Higher", "Monthly", 95, 85, null, null, null, null, null, "Ready"]] },
      { name: "Past figures", rows: [["KPI name", "Department", "Date (last day of the period)", "Figure", "Note"], ["Rate", "Finance", "2026-01-31", 90, null]] },
      { name: "KPI ideas", rows: [["Area", "KPI name", "What it measures"], ["Finance", "Collection rate", "x"]] },
    ]);
    expect(found.departments).toEqual([{ row: 3, name: "Finance", others: "Accounts", parent: null, head: null, headEmail: null }]);
    expect(found.kpis).toMatchObject([{ row: 3, name: "Rate", target: 95, frequency: "Monthly" }]);
    expect(found.figures).toMatchObject([{ row: 2, date: "2026-01-31", value: 90 }]);
  });
});
