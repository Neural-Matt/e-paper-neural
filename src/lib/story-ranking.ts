import { ActionItem, DecisionItem, Signal, StoryPack } from "@/data/types";

const severityWeights: Record<Signal["severity"], number> = {
  Critical: 100,
  High: 80,
  Medium: 60,
  Low: 35,
  Positive: 45,
};

function normalize(value: number, max: number): number {
  if (value <= 0) return 0;
  return Math.min(value / max, 1);
}

function weightedScore(signal: Signal): number {
  const severityScore = severityWeights[signal.severity] * 0.25;
  const financialScore = normalize(signal.financialImpact ?? 0, 2000000) * 100 * 0.2;
  const overdueScore = normalize(signal.daysOverdue ?? 0, 30) * 100 * 0.1;
  const varianceScore = normalize(Math.abs(signal.varianceFromTarget ?? 0), 20) * 100 * 0.1;
  const strategicScore = normalize(signal.strategicImportance ?? 60, 100) * 100 * 0.12;
  const execScore = normalize(signal.executiveRelevance ?? 60, 100) * 100 * 0.12;
  const deptScore = normalize(signal.departmentsAffected ?? 1, 5) * 100 * 0.06;
  const confidenceScore = normalize(signal.confidenceScore, 100) * 100 * 0.05;
  return Math.round(severityScore + financialScore + overdueScore + varianceScore + strategicScore + execScore + deptScore + confidenceScore);
}

function explain(signal: Signal): string {
  return `Ranked high due to ${signal.severity.toLowerCase()} severity, confidence ${signal.confidenceScore}% and elevated business impact.`;
}

export function rankSignals(signals: Signal[]): Signal[] {
  return [...signals]
    .map((signal) => {
      const score = weightedScore(signal);
      return {
        ...signal,
        rankScore: score,
        rankExplanation: explain(signal),
      };
    })
    .sort((left, right) => (right.rankScore ?? 0) - (left.rankScore ?? 0));
}

export function buildStoryPack(signals: Signal[], decisions: DecisionItem[], actions: ActionItem[]): StoryPack {
  const ranked = rankSignals(signals);
  const risks = ranked.filter((signal) => signal.severity !== "Positive");
  const wins = ranked.filter((signal) => signal.severity === "Positive").slice(0, 5);
  const topFive = risks.slice(0, 5);

  return {
    leadStory: topFive[0] ?? null,
    topFiveStories: topFive,
    criticalRisks: risks.filter((signal) => signal.severity === "Critical").slice(0, 5),
    wins,
    decisionsRequired: decisions,
    overdueCommitments: actions.filter((action) => action.status === "Overdue" || action.status === "Blocked"),
  };
}
