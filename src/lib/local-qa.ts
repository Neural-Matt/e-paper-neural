import { DemoDataBundle, Signal, TitanAnswer } from "@/data/types";
import { buildStoryPack, rankSignals } from "@/lib/story-ranking";

function firstByCategory(signals: Signal[], category: Signal["category"]): Signal[] {
  return rankSignals(signals.filter((signal) => signal.category === category)).slice(0, 5);
}

function toRecord(signal: Signal): Record<string, string> {
  return {
    Title: signal.title,
    Severity: signal.severity,
    Owner: signal.owner,
    Department: signal.department,
    Recommendation: signal.recommendedAction,
  };
}

export function answerExecutiveQuestion(question: string, data: DemoDataBundle, signals: Signal[]): TitanAnswer {
  const q = question.toLowerCase();
  const ranked = rankSignals(signals);
  const storyPack = buildStoryPack(ranked, data.decisions, data.actions);

  const intents: Array<{ intent: string; keywords: string[] }> = [
    { intent: "overdue_work", keywords: ["overdue", "late", "past due"] },
    { intent: "blocked_work", keywords: ["blocked", "stuck", "dependency"] },
    { intent: "project_health", keywords: ["project", "schedule", "milestone"] },
    { intent: "kpi_performance", keywords: ["kpi", "performance", "target", "trend"] },
    { intent: "commercial_pipeline", keywords: ["pipeline", "commercial", "opportunit"] },
    { intent: "stalled_opportunities", keywords: ["stalled", "inactive", "stage"] },
    { intent: "financial_exceptions", keywords: ["cost", "budget", "cash", "receivable", "finance"] },
    { intent: "decisions_required", keywords: ["decision", "approve", "outstanding"] },
    { intent: "department_performance", keywords: ["department", "team", "operations"] },
    { intent: "data_freshness", keywords: ["stale", "fresh", "source", "updated"] },
    { intent: "top_risks", keywords: ["risk", "top", "critical"] },
    { intent: "recent_wins", keywords: ["win", "working", "momentum", "positive"] },
  ];

  const detectedIntent = intents.find((intent) => intent.keywords.some((keyword) => q.includes(keyword)))?.intent ?? "top_risks";

  if (detectedIntent === "overdue_work") {
    const overdue = ranked.filter(
      (signal) => signal.type.includes("Overdue") || signal.type.includes("overdue") || (signal.daysOverdue ?? 0) > 0,
    );
    return {
      intent: detectedIntent,
      answer: `${overdue.length} overdue signals are active across current records.`,
      relevantNumber: String(overdue.length),
      supportingRecords: overdue.slice(0, 5).map(toRecord),
      sources: ["Task Register", "Action Register", "Project Tracker"],
      confidenceScore: 90,
      recommendedNextAction: "Run a 15-minute overdue closure standup with all owners.",
      factualSummary: `Detected ${overdue.length} overdue indicators from deterministic rules.`,
      narrativeSource: "Local Engine",
    };
  }

  if (detectedIntent === "blocked_work") {
    const blocked = ranked.filter(
      (signal) => signal.type.toLowerCase().includes("blocked") || signal.type.toLowerCase().includes("blocker"),
    );
    return {
      intent: detectedIntent,
      answer: `${blocked.length} blocked work items require escalation, with critical path impact concentrated in Projects and Finance.`,
      relevantNumber: String(blocked.length),
      supportingRecords: blocked.slice(0, 5).map(toRecord),
      sources: ["Task Register", "Project Tracker"],
      confidenceScore: 88,
      recommendedNextAction: "Assign an executive unblock owner for each critical blocker today.",
      factualSummary: `Blocked signals derived from task and project blocker rules: ${blocked.length}.`,
      narrativeSource: "Local Engine",
    };
  }

  if (detectedIntent === "project_health") {
    const projectSignals = firstByCategory(ranked, "Projects");
    return {
      intent: detectedIntent,
      answer: `${projectSignals.length} material project health signals detected, led by schedule variance and blocker severity.`,
      relevantNumber: String(projectSignals.length),
      supportingRecords: projectSignals.map(toRecord),
      sources: ["Project Tracker"],
      confidenceScore: 89,
      recommendedNextAction: "Focus executive review on projects with negative variance and milestones due in seven days.",
      factualSummary: "Project signals generated from progress variance, blocker severity, and milestone risk logic.",
      narrativeSource: "Local Engine",
    };
  }

  if (detectedIntent === "kpi_performance") {
    const kpiSignals = firstByCategory(ranked, "KPI");
    return {
      intent: detectedIntent,
      answer: `${kpiSignals.length} KPI performance signals are active; revenue attainment and SLA remain key watch areas.`,
      relevantNumber: String(kpiSignals.length),
      supportingRecords: kpiSignals.map(toRecord),
      sources: ["KPI Tracker", "Finance Tracker", "Customer Experience Dashboard"],
      confidenceScore: 86,
      recommendedNextAction: "Publish KPI recovery plans where actual remains below target.",
      factualSummary: "KPI analysis checks target variance, trend direction, and freshness.",
      narrativeSource: "Local Engine",
    };
  }

  if (detectedIntent === "commercial_pipeline" || detectedIntent === "stalled_opportunities") {
    const commercialSignals = firstByCategory(ranked, "Commercial");
    return {
      intent: detectedIntent,
      answer: `${commercialSignals.length} commercial risk or opportunity signals identified, including stalled stage movement on high-value deals.`,
      relevantNumber: String(commercialSignals.length),
      supportingRecords: commercialSignals.map(toRecord),
      sources: ["CRM Pipeline"],
      confidenceScore: 87,
      recommendedNextAction: "Trigger deal-acceleration reviews for stage-stuck and close-date risk opportunities.",
      factualSummary: "Commercial logic evaluates inactivity, stage dwell time, next actions, and close-date risk.",
      narrativeSource: "Local Engine",
    };
  }

  if (detectedIntent === "financial_exceptions") {
    const financeSignals = firstByCategory(ranked, "Finance");
    return {
      intent: detectedIntent,
      answer: `${financeSignals.length} finance exception signals are active, with highest pressure from cost overruns and receivable delays.`,
      relevantNumber: String(financeSignals.length),
      supportingRecords: financeSignals.map(toRecord),
      sources: ["Finance Tracker", "Receivables Ledger"],
      confidenceScore: 91,
      recommendedNextAction: "Prioritize collection escalations and enforce spending controls this week.",
      factualSummary:
        "Finance checks include budget variance, overdue receivables, payroll readiness, cash risk, and pending approvals.",
      narrativeSource: "Local Engine",
    };
  }

  if (detectedIntent === "decisions_required") {
    return {
      intent: detectedIntent,
      answer: `${data.decisions.length} executive decisions are currently outstanding.`,
      relevantNumber: String(data.decisions.length),
      supportingRecords: data.decisions.map((decision) => ({
        Decision: decision.title,
        Owner: decision.owner,
        Deadline: decision.deadline,
        Impact: decision.impact,
      })),
      sources: ["Executive Decision Register"],
      confidenceScore: 93,
      recommendedNextAction: "Assign clear decision deadlines and owners in the Action Centre.",
      factualSummary: "Decision count is computed directly from shared decision records.",
      narrativeSource: "Local Engine",
    };
  }

  if (detectedIntent === "department_performance") {
    const byDept = new Map<string, number>();
    ranked.forEach((signal) => {
      byDept.set(signal.department, (byDept.get(signal.department) ?? 0) + 1);
    });
    const sorted = [...byDept.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
    return {
      intent: detectedIntent,
      answer: `${sorted[0]?.[0] ?? "Executive Office"} currently carries the highest signal concentration.`,
      relevantNumber: String(sorted[0]?.[1] ?? 0),
      supportingRecords: sorted.map(([dept, count]) => ({ Department: dept, Signals: String(count) })),
      sources: ["Signal Engine"],
      confidenceScore: 80,
      factualSummary: "Department signal concentration computed from current ranked signals.",
      narrativeSource: "Local Engine",
    };
  }

  if (detectedIntent === "data_freshness") {
    const stale = ranked.filter((signal) => signal.staleDataWarning);
    return {
      intent: detectedIntent,
      answer: `${stale.length} stale-data warnings are active, mostly in task and KPI streams.`,
      relevantNumber: String(stale.length),
      supportingRecords: stale.slice(0, 5).map(toRecord),
      sources: ["Data Source Monitor", "Signal Engine"],
      confidenceScore: 85,
      recommendedNextAction: "Refresh delayed sources before next executive edition.",
      factualSummary: "Staleness calculated by comparing last updated timestamps against freshness thresholds.",
      narrativeSource: "Local Engine",
    };
  }

  if (detectedIntent === "recent_wins") {
    return {
      intent: detectedIntent,
      answer: `${storyPack.wins.length} recent positive momentum stories are available.`,
      relevantNumber: String(storyPack.wins.length),
      supportingRecords: storyPack.wins.map(toRecord),
      sources: ["Signal Engine"],
      confidenceScore: 82,
      factualSummary: "Wins are positive-severity signals ranked by impact and confidence.",
      narrativeSource: "Local Engine",
    };
  }

  return {
    intent: "top_risks",
    answer: `${storyPack.criticalRisks.length} critical risks are active today, led by ${storyPack.leadStory?.title ?? "execution risk"}.`,
    relevantNumber: String(storyPack.criticalRisks.length),
    supportingRecords: storyPack.criticalRisks.map(toRecord),
    sources: ["Signal Engine"],
    confidenceScore: 92,
    recommendedNextAction: "Review the lead risk and convert mitigation into accountable actions.",
    factualSummary: "Top risks are ranked using severity, impact, overdue days, strategic relevance, and confidence.",
    narrativeSource: "Local Engine",
  };
}
