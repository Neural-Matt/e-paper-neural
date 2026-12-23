import { DemoDataBundle } from "@/data/types";
import { isPastDate } from "@/lib/date";

export interface HealthDimensionScore {
  key: "finance" | "commercial" | "operations" | "projects";
  label: string;
  /** Null when there is nothing to score. Missing data is never treated as good performance. */
  score: number | null;
  driver: string;
  href: string;
}

export interface HealthSummary {
  /** Average of the areas that have data, or null when none do. */
  overall: number | null;
  status: "Healthy" | "Requires attention" | "At risk" | "No data";
  dimensions: HealthDimensionScore[];
}

const clamp = (value: number, min = 0, max = 100) => Math.max(min, Math.min(max, Math.round(value)));
const LOWER_IS_BETTER = /escalation|backlog|overdue|defect|churn|complaint|cost/i;

export function lowerIsBetter(label: string) {
  return LOWER_IS_BETTER.test(label);
}

/** 1.0 means exactly on target; below 1 is behind, regardless of the metric's direction. */
export function attainment(label: string, actual?: number, target?: number) {
  if (actual === undefined || target === undefined || target === 0 || actual === 0) return undefined;
  return lowerIsBetter(label) ? target / actual : actual / target;
}

export function healthStatus(score: number | null): HealthSummary["status"] {
  if (score === null) return "No data";
  return score >= 80 ? "Healthy" : score >= 65 ? "Requires attention" : "At risk";
}

export function computeHealth(data: DemoDataBundle): HealthSummary {
  // Finance: spend discipline + collections
  const budget = data.financeLedger.reduce((s, l) => s + l.budget, 0);
  const actual = data.financeLedger.reduce((s, l) => s + l.actual, 0);
  const overspendPct = budget > 0 ? Math.max(0, ((actual - budget) / budget) * 100) : 0;
  const receivableTotal = data.receivables.reduce((s, r) => s + r.amount, 0);
  const overdueReceivables = data.receivables
    .filter((r) => r.status === "Overdue" || isPastDate(r.dueDate))
    .reduce((s, r) => s + r.amount, 0);
  const overdueShare = receivableTotal > 0 ? overdueReceivables / receivableTotal : 0;
  const finance = clamp(((100 - overspendPct * 4) + (100 - overdueShare * 70)) / 2);

  // Commercial: risk, stalls and close-date slippage across open deals
  const open = data.opportunities.filter((o) => o.stage !== "Won" && o.stage !== "Lost");
  const openCount = Math.max(open.length, 1);
  const atRisk = open.filter((o) => o.atRisk).length / openCount;
  const stalled = open.filter((o) => o.daysInStage > 10).length / openCount;
  const slipped = open.filter((o) => isPastDate(o.expectedCloseDate)).length / openCount;
  const commercial = clamp(100 - atRisk * 40 - stalled * 25 - slipped * 20);

  // Operations: average attainment against target
  const ratios = data.operationMetrics
    .map((m) => attainment(m.label, m.actual, m.target))
    .filter((r): r is number => r !== undefined)
    .map((r) => Math.min(r, 1.05));
  const avgRatio = ratios.length ? ratios.reduce((s, r) => s + r, 0) / ratios.length : 1;
  const operations = clamp(100 - (1 - avgRatio) * 250);

  // Projects: schedule variance, blockers and slippage
  const projectScores = data.projects
    .filter((p) => p.status !== "Completed")
    .map((p) => {
      const variance = Math.min(0, p.progress - p.expectedProgress);
      const blocker = p.blockerSeverity === "Critical" ? 20 : p.blockerSeverity === "High" ? 10 : p.blockerSeverity === "Medium" ? 4 : 0;
      const late = isPastDate(p.dueDate) ? 15 : 0;
      return 100 + variance * 2.5 - blocker - late;
    });
  const projects = clamp(projectScores.length ? projectScores.reduce((s, v) => s + v, 0) / projectScores.length : 100);

  const behindProjects = data.projects.filter((p) => p.progress < p.expectedProgress && p.status !== "Completed").length;
  const offTargetOps = data.operationMetrics.filter((m) => (attainment(m.label, m.actual, m.target) ?? 1) < 0.97).length;

  const hasData = {
    finance: budget > 0 || data.receivables.length > 0,
    commercial: open.length > 0,
    operations: ratios.length > 0,
    projects: projectScores.length > 0,
  };
  const all: HealthDimensionScore[] = [
    {
      key: "finance",
      label: "Finance",
      score: finance,
      driver: `${Math.round(overdueShare * 100)}% of receivables overdue, spend ${overspendPct > 0 ? `${overspendPct.toFixed(1)}% over` : "within"} budget`,
      href: "/finance",
    },
    {
      key: "commercial",
      label: "Commercial",
      score: commercial,
      driver: `${open.filter((o) => isPastDate(o.expectedCloseDate)).length} of ${open.length} open deals past close date`,
      href: "/commercial",
    },
    {
      key: "operations",
      label: "Operations",
      score: operations,
      driver: `${offTargetOps} of ${data.operationMetrics.length} metrics below target`,
      href: "/operations",
    },
    {
      key: "projects",
      label: "Projects",
      score: projects,
      driver: `${behindProjects} of ${data.projects.length} projects behind plan`,
      href: "/projects",
    },
  ];

  const dimensions = all.map((d) => (hasData[d.key] ? d : { ...d, score: null, driver: "No data yet" }));
  const scored = dimensions.flatMap((d) => (d.score === null ? [] : [d.score]));
  const overall = scored.length ? clamp(scored.reduce((s, v) => s + v, 0) / scored.length) : null;
  return { overall, status: healthStatus(overall), dimensions };
}

export function formatMoney(value: number, currency = "ZMW", compact = true): string {
  if (currency === "ZMW") {
    // Kwacha is conventionally written K1.4M, with no space.
    const n = new Intl.NumberFormat("en-GB", { notation: compact ? "compact" : "standard", maximumFractionDigits: compact ? 1 : 0 }).format(Math.abs(value)).toUpperCase();
    return `${value < 0 ? "-" : ""}K${n}`;
  }
  try {
    return new Intl.NumberFormat("en-ZM", {
      style: "currency",
      currency,
      notation: compact ? "compact" : "standard",
      maximumFractionDigits: compact ? 1 : 0,
    }).format(value);
  } catch {
    return `${currency} ${Math.round(value).toLocaleString()}`;
  }
}

export function pipelineSummary(data: DemoDataBundle) {
  const open = data.opportunities.filter((o) => o.stage !== "Won" && o.stage !== "Lost");
  const total = open.reduce((s, o) => s + o.value, 0);
  const weighted = open.reduce((s, o) => s + o.value * (o.probability / 100), 0);
  return { open, total, weighted, atRisk: open.filter((o) => o.atRisk).length };
}
