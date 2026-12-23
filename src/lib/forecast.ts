/** Plain, documented calculations. Nothing here uses AI, and nothing is forecast from too little history. */
export const MIN_POINTS = 6;
export interface Point { period: string; value: number }
export interface Forecast { method: string; slope: number; next: Array<{ period: string; value: number; low: number; high: number }>; used: number; gaps: number; typicalError: number | null }

const steps: Record<string, number> = { daily: 0, weekly: 0, monthly: 1, quarterly: 3, annual: 12 };
const ms = (d: string) => Date.parse(`${d}T00:00:00Z`);
const months = (d: string) => Number(d.slice(0, 4)) * 12 + Number(d.slice(5, 7)) - 1;
const position = (d: string, frequency: string) => (steps[frequency] ? months(d) / steps[frequency] : ms(d) / 86_400_000 / (frequency === "weekly" ? 7 : 1));
function periodAt(n: number, frequency: string) {
  if (!steps[frequency]) return new Date(n * 86_400_000 * (frequency === "weekly" ? 7 : 1)).toISOString().slice(0, 10);
  const m = Math.round(n * steps[frequency]);
  return `${Math.floor(m / 12)}-${String((m % 12) + 1).padStart(2, "0")}-01`;
}
function line(xs: number[], ys: number[]) {
  const n = xs.length, mx = xs.reduce((s, x) => s + x, 0) / n, my = ys.reduce((s, y) => s + y, 0) / n;
  const sxx = xs.reduce((s, x) => s + (x - mx) ** 2, 0), slope = sxx ? xs.reduce((s, x, i) => s + (x - mx) * (ys[i] - my), 0) / sxx : 0, at = (x: number) => my + slope * (x - mx);
  const spread = n > 2 ? Math.sqrt(xs.reduce((s, x, i) => s + (ys[i] - at(x)) ** 2, 0) / (n - 2)) : 0;
  return { slope, at, margin: (x: number) => t95(n - 2) * spread * Math.sqrt(1 + 1 / n + (sxx ? (x - mx) ** 2 / sxx : 0)) };
}
/** 95% two-sided Student's t values, so short histories get honestly wide ranges. */
const t95 = (df: number) => [12.71, 4.3, 3.18, 2.78, 2.57, 2.45, 2.36, 2.31, 2.26, 2.23][df - 1] ?? (df <= 20 ? 2.13 : df <= 30 ? 2.05 : 1.98);

/** Straight-line trend with a 95% prediction range. Returns the reason when there is not enough history. */
export function forecast(points: Point[], frequency: string, ahead = 3): Forecast | string {
  const list = [...points].sort((a, b) => a.period.localeCompare(b.period)).slice(-24);
  if (list.length < MIN_POINTS) return `A forecast needs at least ${MIN_POINTS} figures. There ${list.length === 1 ? "is" : "are"} ${list.length}.`;
  const xs = list.map((p) => position(p.period, frequency)), ys = list.map((p) => p.value), fit = line(xs, ys), last = xs.at(-1)!;
  // How far out this method would have been on the latest figures it had not yet seen.
  const errors = [3, 2, 1].filter((k) => list.length - k >= 4).map((k) => { const n = list.length - k; return Math.abs(line(xs.slice(0, n), ys.slice(0, n)).at(xs[n]) - ys[n]); });
  return {
    method: `Straight-line trend through the last ${list.length} figures, with a 95% prediction range`, slope: fit.slope, used: list.length, gaps: Math.round(last - xs[0]) + 1 - list.length, typicalError: errors.length ? errors.reduce((s, e) => s + e, 0) / errors.length : null,
    next: Array.from({ length: ahead }, (_, i) => { const x = last + i + 1, value = fit.at(x), m = fit.margin(x); return { period: periodAt(x, frequency), value, low: value - m, high: value + m }; }),
  };
}
const median = (v: number[]) => { const s = [...v].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
/** Figures far from the usual level: more than 3.5 robust deviations from the median. */
export function anomalies(points: Point[]): Point[] {
  if (points.length < MIN_POINTS) return [];
  const mid = median(points.map((p) => p.value)), mad = median(points.map((p) => Math.abs(p.value - mid)));
  return mad ? points.filter((p) => (0.6745 * Math.abs(p.value - mid)) / mad > 3.5) : [];
}

export interface ScenarioLine { id: string; name: string; type: "income" | "cost"; monthly: number; growth: number; best: number; worst: number }
export interface ScenarioModel { currency: string; months: number; cash: number; lines: ScenarioLine[] }
export type Case = "worst" | "base" | "best";
/** `growth` is % per month. `best` and `worst` change a line's monthly amount by a percentage. */
export function runScenario(m: ScenarioModel, which: Case, adjust: Record<string, number> = {}) {
  let cash = m.cash, income = 0, cost = 0, lowest = m.cash, shortfall: number | null = m.cash < 0 ? 0 : null;
  const path = Array.from({ length: m.months }, (_, i) => {
    let net = 0;
    for (const l of m.lines) {
      const amount = l.monthly * (1 + (which === "base" ? 0 : l[which]) / 100) * (1 + (adjust[l.id] ?? 0) / 100) * (1 + l.growth / 100) ** i;
      if (l.type === "income") { income += amount; net += amount; } else { cost += amount; net -= amount; }
    }
    cash += net; lowest = Math.min(lowest, cash);
    if (cash < 0 && shortfall === null) shortfall = i + 1;
    return { month: i + 1, net, cash };
  });
  return { income, cost, result: income - cost, cash, lowest, shortfall, path };
}
/** What a 10% rise in each line, on its own, does to the base result. Largest effect first. */
export function sensitivity(m: ScenarioModel) {
  const base = runScenario(m, "base").result;
  return m.lines.map((l) => ({ id: l.id, name: l.name, effect: runScenario(m, "base", { [l.id]: 10 }).result - base })).sort((a, b) => Math.abs(b.effect) - Math.abs(a.effect));
}
