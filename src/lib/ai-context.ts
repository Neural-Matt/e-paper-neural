import { localDate } from "@/lib/date";
import { DemoDataBundle, Signal } from "@/data/types";
import { HealthSummary, pipelineSummary } from "@/lib/metrics";

/**
 * A compact, factual snapshot of the live workspace for the language model.
 * Facts are computed locally; the model only narrates them.
 */
export function buildAiContext(data: DemoDataBundle, rankedSignals: Signal[], health: HealthSummary, userName: string) {
  const pipeline = pipelineSummary(data);
  const openActions = data.actions.filter((a) => a.status !== "Completed");
  const snapshot = {
    organisation: data.organisationName,
    reader: userName,
    today: localDate(),
    health: {
      overall: health.overall,
      status: health.status,
      dimensions: health.dimensions.map((d) => ({ area: d.label, score: d.score, driver: d.driver })),
    },
    topSignals: rankedSignals
      .filter((s) => s.severity !== "Positive")
      .slice(0, 12)
      .map((s) => ({ title: s.title, severity: s.severity, owner: s.owner, area: s.category, detail: s.description, recommended: s.recommendedAction })),
    wins: rankedSignals.filter((s) => s.severity === "Positive").slice(0, 5).map((s) => s.title),
    openActions: openActions.slice(0, 15).map((a) => ({ title: a.title, owner: a.owner, due: a.dueDate, status: a.status, priority: a.priority })),
    pendingDecisions: data.decisions
      .filter((d) => (d.status ?? "Pending") === "Pending")
      .map((d) => ({ title: d.title, owner: d.owner, deadline: d.deadline, impact: d.impact })),
    projects: data.projects.map((p) => ({ name: p.name, status: p.status, progress: p.progress, expected: p.expectedProgress, due: p.dueDate, blockers: p.blockers, owner: p.owner })),
    pipeline: {
      openValue: Math.round(pipeline.total),
      weightedValue: Math.round(pipeline.weighted),
      deals: pipeline.open.map((o) => ({ account: o.account, stage: o.stage, value: o.value, probability: o.probability, daysInStage: o.daysInStage, expectedClose: o.expectedCloseDate, nextAction: o.nextAction ?? null })),
    },
    finance: {
      metrics: data.financeMetrics.map((m) => `${m.label}: ${m.value} (${m.delta})`),
      overBudget: data.financeLedger.filter((l) => l.actual > l.budget).map((l) => ({ line: l.category, budget: l.budget, actual: l.actual })),
      overdueReceivables: data.receivables.filter((r) => r.status === "Overdue").map((r) => ({ account: r.account, amount: r.amount, due: r.dueDate })),
    },
    operations: data.operationMetrics.map((m) => ({ metric: m.label, actual: m.actual, target: m.target })),
    currency: "ZMW (Kwacha, shown as K)",
  };
  return JSON.stringify(snapshot);
}
