import { describe, expect, it } from "vitest";
import { evaluate, parseFormula, Value } from "@/lib/formula";
import { calculate, checkFields, cleanValue, guessType, summarise, TrackerField } from "@/lib/tracker";

const run = (f: string, row: Record<string, Value> = {}) => evaluate(parseFormula(f), (n) => row[n] ?? null, "2027-01-10");
const text = (key: string, label: string, type: TrackerField["type"], extra = {}): TrackerField => ({ key, label, type, ...extra });

describe("formulas", () => {
  it("calculates with the usual precedence", () => {
    expect([run("1 + 2 * 3"), run("(1 + 2) * 3"), run("10 - 4 - 3"), run("-[a] * 2", { a: 3 }), run("ROUND(1.005, 2)"), run('=IF([a] >= 5, "High", "Low")', { a: 7 }), run("DAYS([d], TODAY())", { d: "2027-01-15" })]).toEqual([7, 9, 3, -6, 1.01, "High", 5]);
  });
  it("keeps missing data missing, and never divides into infinity", () => {
    for (const f of ["[gone] + 1", "SUM(1, [gone])", "[gone] > 5", "IF([gone] > 5, 1, 2)", "5 / 0"]) expect(run(f), f).toBeNull();
    expect(run("IFBLANK([gone], 0) + 1")).toBe(1);
  });
  it("refuses anything outside the language", () => {
    for (const f of ["constructor(1)", "process.exit()", "[a].b", "1 +", "alert(1)", "__proto__", "toString()", "SUM()", "1 2", "a; b"]) expect(() => run(f), f).toThrow();
    expect(() => parseFormula("(".repeat(500) + "1" + ")".repeat(400))).toThrow();
  });
});

describe("tracker columns", () => {
  const fields = [text("a", "Invoiced", "currency"), text("b", "Paid", "currency"), text("c", "Outstanding", "formula", { formula: "[Invoiced] - [Paid]" }), text("d", "Share", "formula", { formula: "ROUND([outstanding] / [Invoiced] * 100, 1)" })];
  it("works out formulas that use other formulas", () => {
    expect(calculate([...fields].reverse(), [{ a: 200, b: 50 }, { a: 100, b: null }], "2027-01-10")).toEqual([{ a: 200, b: 50, c: 150, d: 75 }, { a: 100, b: null, c: null, d: null }]);
  });
  it("explains unusable columns", () => {
    expect(checkFields(fields)).toBeNull();
    expect(checkFields([text("x", "X", "formula", { formula: "[Y]" }), text("y", "Y", "formula", { formula: "[X]" })])).toMatch(/back to itself/);
    expect(checkFields([text("x", "X", "formula", { formula: "[Nope] + 1" })])).toMatch(/no column called "Nope"/);
    expect(checkFields([text("x", "Same", "text"), text("y", "same ", "text")])).toMatch(/Two columns/);
  });
  it("cleans values without guessing", () => {
    expect(cleanValue(text("n", "Amount", "currency"), "K 1,250.50").value).toBe(1250.5);
    expect(cleanValue(text("n", "Amount", "number"), "n/a").error).toMatch(/not a number/);
    expect(cleanValue(text("d", "Date", "date"), "2027-02-31").error).toMatch(/not a date/);
    expect(cleanValue(text("c", "Stage", "choice", { options: ["Won"] }), "won").value).toBe("Won");
  });
  it("recognises column types, and leaves codes as text", () => {
    expect(guessType(["1", "2.5"]).type).toBe("number"); expect(guessType(["0977123456"]).type).toBe("text"); expect(guessType(["2027-01-01"]).type).toBe("date");
    expect(guessType(["12%", "5%"]).type).toBe("percent"); expect(guessType(Array.from({ length: 12 }, (_, i) => (i % 2 ? "Open" : "Won")))).toEqual({ type: "choice", options: ["Open", "Won"] });
  });
  it("reports how many rows were left out of a figure", () => {
    const rows = [{ s: "Open", v: 10 }, { s: "Open", v: null }, { s: "Won", v: 30 }];
    expect(summarise(rows, { measure: "average", field: "v" })).toEqual([{ label: "Total", value: 20, used: 2, missing: 1 }]);
    expect(summarise(rows, { measure: "sum", field: "v", groupBy: "s" })).toEqual([{ label: "Open", value: 10, used: 1, missing: 1 }, { label: "Won", value: 30, used: 1, missing: 0 }]);
    expect(summarise([], { measure: "sum", field: "v" })).toEqual([{ label: "Total", value: null, used: 0, missing: 0 }]);
  });
});
