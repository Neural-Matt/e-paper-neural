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

const followUpsByIntent: Record<string, string[]> = {
  overdue_work: ["Who owns the most overdue work?", "What is blocked right now?", "What are the top risks today?"],
  blocked_work: ["Which projects are behind schedule?", "What decisions are outstanding?", "What is overdue?"],
  project_health: ["Which project has the worst variance?", "What is blocked right now?", "Where are costs above budget?"],
  kpi_performance: ["Which metrics are furthest below target?", "What changed this week?", "What wins did we see?"],
  commercial_pipeline: ["Which deals are past their close date?", "What is our weighted forecast?", "What decisions are outstanding?"],
  stalled_opportunities: ["Which deals are past their close date?", "What is our weighted forecast?", "Who owns the stalled deals?"],
  financial_exceptions: ["Which receivables are overdue?", "Where are costs above budget?", "What is our cash position?"],
  decisions_required: ["What are the top risks today?", "What is overdue?", "What wins did we see?"],
  department_performance: ["What is blocked right now?", "Which departments have stale data?", "What are the top risks today?"],
  data_freshness: ["Which sources are failing?", "What are the top risks today?", "What is overdue?"],
  recent_wins: ["What are the top risks today?", "What changed this week?", "Which projects are on track?"],
  what_changed: ["What are the top risks today?", "What wins did we see?", "What decisions are outstanding?"],
  person_focus: ["What is overdue?", "What decisions are outstanding?", "What are the top risks today?"],
  top_risks: ["What should I do first today?", "What decisions are outstanding?", "What is overdue?"],
};

export function answerExecutiveQuestion(question: string, data: DemoDataBundle, signals: Signal[]): TitanAnswer {
  const answer = answerCore(question, data, signals);
  return { ...answer, followUps: answer.followUps ?? followUpsByIntent[answer.intent] ?? followUpsByIntent.top_risks };
}

function answerCore(question: string, data: DemoDataBundle, signals: Signal[]): TitanAnswer {
  const q = question.toLowerCase();
  const ranked = rankSignals(signals);
  const storyPack = buildStoryPack(ranked, data.decisions, data.actions);

  const intents: Array<{ intent: string; keywords: string[] }> = [
    { intent: "overdue_work", keywords: ["overdue", "late", "past due"] },
    { intent: "blocked_work", keywords: ["blocked", "stuck", "dependency"] },
    { intent: "project_health", keywords: ["project", "schedule", "milestone"] },
    { intent: "kpi_performance", keywords: ["kpi", "performance", "target", "trend"] },
    { intent: "commercial_pipeline", keywords: ["pipeline", "commercial", "opportunit", "deal", "forecast", "close date"] },
    { intent: "stalled_opportunities", keywords: ["stalled", "inactive", "stage"] },
    { intent: "financial_exceptions", keywords: ["cost", "budget", "cash", "receivable", "finance", "spend", "money"] },
    { intent: "decisions_required", keywords: ["decision", "approve", "outstanding"] },
    { intent: "data_freshness", keywords: ["stale", "fresh", "source", "updated"] },
    { intent: "department_performance", keywords: ["department", "team", "operations"] },
    { intent: "top_risks", keywords: ["risk", "top", "critical", "first", "priorit", "focus"] },
    { intent: "recent_wins", keywords: ["win", "working", "momentum", "positive"] },
  ];

  const names = Array.from(new Set([...data.users.map((u) => u.name), ...data.departments.map((d) => d.owner).filter(Boolean)]));
  const person = names.find((name) => q.includes(name.toLowerCase()) || q.includes(name.split(" ")[0].toLowerCase()));
  if (person) {
    const owned = data.actions.filter((a) => a.owner === person && a.status !== "Completed");
    const theirSignals = ranked.filter((s) => s.owner === person && s.severity !== "Positive");
    const late = owned.filter((a) => a.status === "Overdue" || a.status === "Blocked").length;
    return {
      intent: "person_focus",
      answer: `${person} owns ${owned.length} open actions (${late} overdue or blocked) and ${theirSignals.length} active risk signals. Most pressing: ${theirSignals[0]?.title ?? owned[0]?.title ?? "nothing urgent"}.`,
      relevantNumber: String(owned.length),
      supportingRecords: [
        ...owned.slice(0, 5).map((a) => ({ Item: a.title, Type: "Action", Status: a.status, Due: a.dueDate })),
        ...theirSignals.slice(0, 5).map((s) => ({ Item: s.title, Type: "Signal", Status: s.severity, Due: "" })),
      ],
      sources: ["Action Register", "Signal Engine"],
      confidenceScore: 90,
      recommendedNextAction: theirSignals[0]?.recommendedAction,
      factualSummary: `${person}: ${owned.length} open actions, ${late} stuck, ${theirSignals.length} risk signals.`,
      narrativeSource: "Local Engine",
    };
  }

  if (/(chang|\bnew\b|this week|since)/.test(q)) {
    const recent = ranked.filter((s) => s.severity === "Positive" || s.type.toLowerCase().includes("moved") || s.type.toLowerCase().includes("trend")).slice(0, 4);
    const risks = ranked.filter((s) => s.severity === "Critical" || s.severity === "High").slice(0, 4);
    const items = [...risks, ...recent];
    return {
      intent: "what_changed",
      answer: `${risks.length} high-severity issues surfaced and ${recent.length} positive movements were detected. Leading change: ${risks[0]?.title ?? recent[0]?.title ?? "no material change"}.`,
      relevantNumber: String(items.length),
      supportingRecords: items.map(toRecord),
      sources: ["Signal Engine"],
      confidenceScore: 84,
      recommendedNextAction: risks[0]?.recommendedAction,
      factualSummary: `Changes: ${risks.map((r) => r.title).join("; ")}. Positive: ${recent.map((r) => r.title).join("; ")}.`,
      narrativeSource: "Local Engine",
    };
  }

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
