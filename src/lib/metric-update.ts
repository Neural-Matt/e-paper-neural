import { localStamp } from "@/lib/date";
import { DemoDataBundle, KPI, OperationMetric, StatusTone } from "@/data/types";
import { attainment } from "@/lib/metrics";

export function formatKpiValue(unit: KPI["unit"] | undefined, value: number, previous?: string): string {
  if (unit === "currency") return value >= 1000000 ? `K${(value / 1000000).toFixed(1)}M` : `K${Math.round(value / 1000)}k`;
  if (unit === "percent" || previous?.includes("%")) return `${value}%`;
  return value.toLocaleString();
}

function toneFor(label: string, actual: number, target?: number): StatusTone {
  const ratio = attainment(label, actual, target);
  if (ratio === undefined) return "neutral";
  return ratio >= 1 ? "positive" : ratio >= 0.95 ? "warning" : "critical";
}

/** Update a KPI or operational metric value, recomputing display value, tone and trend. */
export function applyMetricValue(
  data: DemoDataBundle,
  collection: "kpis" | "operationMetrics",
  id: string,
  value: number,
): KPI | OperationMetric | null {
  const now = localStamp();
  if (collection === "kpis") {
    const kpi = data.kpis.find((k) => k.id === id);
    if (!kpi) return null;
    const previous = kpi.actual;
    const diff = previous !== undefined ? value - previous : 0;
    return {
      ...kpi,
      actual: value,
      previousActual: previous,
      value: formatKpiValue(kpi.unit, value, kpi.value),
      delta: previous === undefined ? kpi.delta : `${diff >= 0 ? "+" : "-"}${formatKpiValue(kpi.unit, Math.abs(diff), kpi.value)}`,
      deltaDirection: diff > 0 ? "up" : diff < 0 ? "down" : "flat",
      tone: toneFor(kpi.label, value, kpi.target),
      lastUpdated: now,
    };
  }
  const metric = data.operationMetrics.find((m) => m.id === id);
  if (!metric) return null;
  return {
    ...metric,
    actual: value,
    value: metric.value.includes("%") ? `${value}%` : value.toLocaleString(),
    tone: toneFor(metric.label, value, metric.target),
    lastUpdated: now,
  };
}
