import { demoDataBundle } from "@/data/demo-data";
import { DemoDataBundle } from "@/data/types";

/** The date the seed data was authored against. Seed dates are shifted so this day becomes "today". */
const SEED_ANCHOR = new Date("2026-07-25T00:00:00");
const ISO_DATE = /^(\d{4}-\d{2}-\d{2})(T[\d:.]+)?$/;
const DAY_MS = 24 * 60 * 60 * 1000;

function shiftDateString(value: string, offsetDays: number): string {
  const match = ISO_DATE.exec(value);
  if (!match) return value;
  const date = new Date(match[2] ? value : `${match[1]}T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  const shifted = new Date(date.getTime() + offsetDays * DAY_MS);
  const pad = (n: number) => String(n).padStart(2, "0");
  const day = `${shifted.getFullYear()}-${pad(shifted.getMonth() + 1)}-${pad(shifted.getDate())}`;
  if (!match[2]) return day;
  return `${day}T${pad(shifted.getHours())}:${pad(shifted.getMinutes())}:${pad(shifted.getSeconds())}`;
}

function shiftDeep<T>(value: T, offsetDays: number): T {
  if (typeof value === "string") return shiftDateString(value, offsetDays) as T;
  if (Array.isArray(value)) return value.map((item) => shiftDeep(item, offsetDays)) as T;
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, shiftDeep(item, offsetDays)])) as T;
  }
  return value;
}

/** Labels for the last six months ending with the current month, e.g. ["Jul", ..., "Dec"]. */
function trailingMonthLabels(count = 6): string[] {
  const now = new Date();
  return Array.from({ length: count }, (_, idx) => {
    const d = new Date(now.getFullYear(), now.getMonth() - (count - 1 - idx), 1);
    return d.toLocaleDateString("en-GB", { month: "short" });
  });
}

/** A fresh copy of the demo workspace with every date moved so the story is always "current". */
export function freshSeedBundle(): DemoDataBundle {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const offsetDays = Math.round((today.getTime() - SEED_ANCHOR.getTime()) / DAY_MS);
  const shifted = shiftDeep(demoDataBundle, offsetDays);

  const labels = trailingMonthLabels();
  const relabel = (series: unknown) =>
    (series as Array<Record<string, unknown>>).map((point, idx) => ({ ...point, month: labels[idx] ?? point.month }));

  return {
    ...shifted,
    decisions: shifted.decisions.map((decision) => ({ ...decision, status: decision.status ?? "Pending" })),
    charts: {
      ...shifted.charts,
      revenueVsTarget: relabel(shifted.charts.revenueVsTarget),
      budgetVsActual: relabel(shifted.charts.budgetVsActual),
      monthlyRevenue: relabel(shifted.charts.monthlyRevenue),
      kpiTrend: relabel(shifted.charts.kpiTrend),
    },
  };
}
