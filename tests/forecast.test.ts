import { describe, expect, it } from "vitest";
import { anomalies, forecast, runScenario, ScenarioModel, sensitivity } from "@/lib/forecast";

const month = (n: number) => `${2026 + Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, "0")}-01`;
const series = (values: number[], from = 0) => values.map((value, i) => ({ period: month(from + i), value }));
describe("forecasts", () => {
  it("refuses short histories and says why", () => expect(forecast(series([1, 2, 3]), "monthly")).toMatch(/at least 6 figures. There are 3/));
  it("continues a clear trend across the year end", () => {
    const f = forecast(series([10, 20, 30, 40, 50, 60], 7), "monthly", 2); if (typeof f === "string") throw new Error(f);
    expect(f.next.map((n) => [n.period, Math.round(n.value)])).toEqual([["2027-02-01", 70], ["2027-03-01", 80]]); expect(f.typicalError).toBeCloseTo(0); expect(f.gaps).toBe(0);
  });
  it("gives a wider range to noisier and more distant figures, and counts gaps", () => {
    const calm = forecast(series([10, 11, 10, 11, 10, 11]), "monthly"), wild = forecast(series([10, 30, 5, 40, 2, 35]), "monthly"); if (typeof calm === "string" || typeof wild === "string") throw new Error();
    const width = (n: { low: number; high: number }) => n.high - n.low; expect(width(wild.next[0])).toBeGreaterThan(width(calm.next[0]) * 5); expect(width(wild.next[2])).toBeGreaterThan(width(wild.next[0]));
    const gap = forecast([...series([1, 2, 3]), ...series([6, 7, 8], 5)], "monthly", 1); expect(gap).toMatchObject({ gaps: 2, next: [{ period: "2026-09-01" }] }); if (typeof gap !== "string") expect(gap.next[0].value).toBeCloseTo(9);
  });
  it("points out unusual figures only", () => { expect(anomalies(series([10, 11, 9, 10, 95, 10, 11])).map((p) => p.value)).toEqual([95]); expect(anomalies(series([5, 5, 5, 5, 5, 5]))).toEqual([]); });
});
describe("scenarios", () => {
  const model: ScenarioModel = { currency: "ZMW", months: 3, cash: 100, lines: [{ id: "a", name: "Sales", type: "income", monthly: 1000, growth: 10, best: 20, worst: -50 }, { id: "b", name: "Pay", type: "cost", monthly: 800, growth: 0, best: 0, worst: 10 }] };
  it("compares cases and finds the first month short of cash", () => {
    const [worst, base, best] = (["worst", "base", "best"] as const).map((c) => runScenario(model, c));
    expect(base.result).toBeCloseTo(3310 - 2400); expect(base.cash).toBeCloseTo(1010); expect(best.result).toBeGreaterThan(base.result); expect(worst).toMatchObject({ shortfall: 1 }); expect(base.shortfall).toBeNull();
    expect(sensitivity(model).map((s) => [s.name, Math.round(s.effect)])).toEqual([["Sales", 331], ["Pay", -240]]);
  });
});
