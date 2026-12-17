import { DemoDataBundle, Signal } from "@/data/types";
import { daysBetween, isPastDate, isStale, parseDate, withinDays } from "@/lib/date";
import { formatMoney, lowerIsBetter } from "@/lib/metrics";

function fmtKpi(unit: "currency" | "percent" | "count" | undefined, value: number | undefined) {
  if (value === undefined) return "n/a";
  if (unit === "currency") return formatMoney(value);
  if (unit === "percent") return `${value}%`;
  return value.toLocaleString();
}

function baseSignal(input: Omit<Signal, "detectedDate">): Signal {
  return {
    ...input,
    detectedDate: new Date().toISOString(),
  };
}

export function generateSignals(data: DemoDataBundle): Signal[] {
  const signals: Signal[] = [];

  for (const task of data.tasks) {
    if (task.status !== "Completed" && isPastDate(task.dueDate)) {
      signals.push(
        baseSignal({
          id: `task-overdue-${task.id}`,
          type: "Overdue task",
          category: "Tasks",
          severity: "High",
          title: `Task overdue: ${task.title}`,
          description: `${task.title} is past due date ${task.dueDate ?? "unknown"}.`,
          whyItMatters: "Overdue commitments create downstream delivery and governance risk.",
          owner: task.owner ?? "Unassigned",
          department: task.department,
          source: task.source,
          evidence: [`Status: ${task.status}`, `Due date: ${task.dueDate ?? "missing"}`],
          recommendedAction: "Reassign ownership and enforce a 24-hour catch-up plan.",
          confidenceScore: 88,
          relatedRecordId: task.id,
          daysOverdue: task.dueDate ? Math.max(0, daysBetween(new Date(task.dueDate), new Date())) : undefined,
          executiveRelevance: 75,
          strategicImportance: 72,
          departmentsAffected: 1,
        }),
      );
    }

    if (task.priority === "Critical" && task.status === "Blocked") {
      signals.push(
        baseSignal({
          id: `task-critical-blocked-${task.id}`,
          type: "High-priority task blocked",
          category: "Tasks",
          severity: "Critical",
          title: `Critical blocked task: ${task.title}`,
          description: "A critical task is currently blocked and cannot advance.",
          whyItMatters: "Critical path obstruction can cause launch or compliance misses.",
          owner: task.owner ?? "Unassigned",
          department: task.department,
          source: task.source,
          evidence: [`Priority: ${task.priority}`, `Status: ${task.status}`],
          recommendedAction: "Escalate blocker to executive owner and allocate temporary workaround.",
          confidenceScore: 92,
          relatedRecordId: task.id,
          executiveRelevance: 95,
          strategicImportance: 90,
          departmentsAffected: 2,
        }),
      );
    }

    if (task.status !== "Completed" && withinDays(task.dueDate, 3)) {
      signals.push(
        baseSignal({
          id: `task-due-soon-${task.id}`,
          type: "Task due within three days",
          category: "Tasks",
          severity: "Medium",
          title: `Due soon: ${task.title}`,
          description: "Task is due in the next three days.",
          whyItMatters: "Near-term commitments need immediate execution discipline.",
          owner: task.owner ?? "Unassigned",
          department: task.department,
          source: task.source,
          evidence: [`Due date: ${task.dueDate ?? "missing"}`],
          recommendedAction: "Confirm delivery owner and track progress daily until closure.",
          confidenceScore: 80,
          relatedRecordId: task.id,
          executiveRelevance: 64,
          strategicImportance: 60,
          departmentsAffected: 1,
        }),
      );
    }

    if (!task.owner) {
      signals.push(
        baseSignal({
          id: `task-no-owner-${task.id}`,
          type: "Task without an owner",
          category: "Tasks",
          severity: "High",
          title: `Unowned task: ${task.title}`,
          description: "Task does not have a named owner.",
          whyItMatters: "Unowned work frequently stalls and weakens accountability.",
          owner: "Unassigned",
          department: task.department,
          source: task.source,
          evidence: ["Owner is missing"],
          recommendedAction: "Assign an accountable owner before the next briefing cycle.",
          confidenceScore: 95,
          relatedRecordId: task.id,
          executiveRelevance: 82,
          strategicImportance: 70,
          departmentsAffected: 1,
        }),
      );
    }

    if (isStale(task.updatedAt, 72)) {
      signals.push(
        baseSignal({
          id: `task-stale-${task.id}`,
          type: "Task not updated recently",
          category: "Tasks",
          severity: "Medium",
          title: `Stale task update: ${task.title}`,
          description: "Task has not been updated recently.",
          whyItMatters: "Stale task telemetry reduces decision confidence.",
          owner: task.owner ?? "Unassigned",
          department: task.department,
          source: task.source,
          evidence: [`Last updated: ${task.updatedAt}`],
          recommendedAction: "Require update or closure note before next executive digest.",
          confidenceScore: 84,
          relatedRecordId: task.id,
          executiveRelevance: 58,
          strategicImportance: 55,
          departmentsAffected: 1,
          staleDataWarning: true,
        }),
      );
    }
  }

  for (const project of data.projects) {
    const variance = project.progress - project.expectedProgress;

    if (variance < 0) {
      signals.push(
        baseSignal({
          id: `project-below-expected-${project.id}`,
          type: "Project progress below expected progress",
          category: "Projects",
          severity: variance <= -12 ? "Critical" : "High",
          title: `Project below expected pace: ${project.name}`,
          description: `Progress ${project.progress}% versus expected ${project.expectedProgress}%.`,
          whyItMatters: "Schedule variance can compound into launch delays and budget inefficiency.",
          owner: project.owner,
          department: project.department,
          source: "Project Tracker",
          evidence: [`Variance: ${variance} points`, `Status: ${project.status}`],
          recommendedAction: "Re-baseline milestones and clear top blocker with an executive owner.",
          confidenceScore: 90,
          relatedRecordId: project.id,
          varianceFromTarget: variance,
          strategicImportance: project.strategicImportance,
          executiveRelevance: 90,
          departmentsAffected: 2,
        }),
      );
    }

    if (project.blockerSeverity === "Critical") {
      signals.push(
        baseSignal({
          id: `project-critical-blocker-${project.id}`,
          type: "Critical blocker",
          category: "Projects",
          severity: "Critical",
          title: `Critical blocker on ${project.name}`,
          description: project.blockers,
          whyItMatters: "Critical blockers can halt major workstreams and cause contractual risk.",
          owner: project.owner,
          department: project.department,
          source: "Project Tracker",
          evidence: [project.blockers],
          recommendedAction: "Escalate dependency owner and approve temporary mitigation path.",
          confidenceScore: 93,
          relatedRecordId: project.id,
          strategicImportance: project.strategicImportance,
          executiveRelevance: 96,
          departmentsAffected: 3,
        }),
      );
    }

    if (isPastDate(project.dueDate) && project.status !== "Completed") {
      signals.push(
        baseSignal({
          id: `project-overdue-${project.id}`,
          type: "Project overdue",
          category: "Projects",
          severity: "High",
          title: `Overdue project: ${project.name}`,
          description: `${project.name} is overdue and still not completed.`,
          whyItMatters: "Overdue programs typically drive cascading cost and execution drag.",
          owner: project.owner,
          department: project.department,
          source: "Project Tracker",
          evidence: [`Due date: ${project.dueDate}`, `Status: ${project.status}`],
          recommendedAction: "Escalate governance and approve corrective timeline within 24 hours.",
          confidenceScore: 89,
          relatedRecordId: project.id,
          daysOverdue: Math.max(0, daysBetween(new Date(project.dueDate), new Date())),
          strategicImportance: project.strategicImportance,
          executiveRelevance: 88,
          departmentsAffected: 2,
        }),
      );
    }

    if (withinDays(project.milestoneDueDate, 7) && variance < 0) {
      signals.push(
        baseSignal({
          id: `project-milestone-risk-${project.id}`,
          type: "Upcoming milestone at risk",
          category: "Projects",
          severity: "High",
          title: `Milestone at risk: ${project.milestone}`,
          description: `${project.name} has a near milestone with negative progress variance.`,
          whyItMatters: "Near-term milestone miss reduces executive plan reliability.",
          owner: project.owner,
          department: project.department,
          source: "Project Tracker",
          evidence: [`Milestone due: ${project.milestoneDueDate ?? "unknown"}`, `Variance: ${variance}`],
          recommendedAction: "Create an accelerated completion plan with daily status checkpoints.",
          confidenceScore: 86,
          relatedRecordId: project.id,
          strategicImportance: project.strategicImportance,
          executiveRelevance: 84,
          departmentsAffected: 2,
        }),
      );
    }

    if (project.budgetSpent && project.budgetSpent > project.budget) {
      signals.push(
        baseSignal({
          id: `project-budget-overrun-${project.id}`,
          type: "Budget overrun",
          category: "Projects",
          severity: "High",
          title: `Budget overrun on ${project.name}`,
          description: `Spent ${formatMoney(project.budgetSpent)} against a budget of ${formatMoney(project.budget)}.`,
          whyItMatters: "Budget overruns reduce available capacity for strategic initiatives.",
          owner: project.owner,
          department: project.department,
          source: "Project Tracker",
          evidence: [`Budget: ${project.budget}`, `Spent: ${project.budgetSpent}`],
          recommendedAction: "Freeze non-essential spend and approve revised financial controls.",
          confidenceScore: 91,
          relatedRecordId: project.id,
          financialImpact: project.budgetSpent - project.budget,
          strategicImportance: project.strategicImportance,
          executiveRelevance: 82,
          departmentsAffected: 1,
        }),
      );
    }
  }

  for (const kpi of data.kpis) {
    const hasTarget = typeof kpi.target === "number";
    const hasActual = typeof kpi.actual === "number";
    const actual = hasActual ? kpi.actual : undefined;
    const target = hasTarget ? kpi.target : undefined;
    // Positive variance always means "better than target", including lower-is-better KPIs such as overdue counts.
    const sign = lowerIsBetter(kpi.label) ? -1 : 1;
    const variance = actual !== undefined && target !== undefined ? (actual - target) * sign : undefined;

    if (actual !== undefined && target !== undefined && variance !== undefined && variance < 0) {
      signals.push(
        baseSignal({
          id: `kpi-below-target-${kpi.id}`,
          type: "Actual below target",
          category: "KPI",
          severity: Math.abs(variance!) >= 10 ? "High" : "Medium",
          title: `KPI below target: ${kpi.label}`,
          description: `${kpi.label} at ${fmtKpi(kpi.unit, actual)} against a target of ${fmtKpi(kpi.unit, target)}.`,
          whyItMatters: "Below-target KPI performance indicates execution and growth risk.",
          owner: kpi.owner ?? "KPI Owner",
          department: kpi.department ?? "Unknown",
          source: kpi.source ?? "KPI Tracker",
          evidence: [`Variance: ${variance}`],
          recommendedAction: "Trigger root-cause review and assign recovery owner.",
          confidenceScore: 87,
          relatedRecordId: kpi.id,
          varianceFromTarget: variance,
          strategicImportance: kpi.strategicImportance,
          executiveRelevance: 85,
          departmentsAffected: 1,
        }),
      );
    }

    if (actual !== undefined && target !== undefined && variance !== undefined && variance > Math.max(3, target * 0.05)) {
      signals.push(
        baseSignal({
          id: `kpi-above-target-${kpi.id}`,
          type: "Actual materially above target",
          category: "KPI",
          severity: "Positive",
          title: `KPI outperforming target: ${kpi.label}`,
          description: `${kpi.label} at ${fmtKpi(kpi.unit, actual)}, ahead of the ${fmtKpi(kpi.unit, target)} target.`,
          whyItMatters: "Outperformance indicates repeatable tactics and capacity upside.",
          owner: kpi.owner ?? "KPI Owner",
          department: kpi.department ?? "Unknown",
          source: kpi.source ?? "KPI Tracker",
          evidence: [`Variance: ${variance}`],
          recommendedAction: "Document winning pattern and replicate across adjacent teams.",
          confidenceScore: 83,
          relatedRecordId: kpi.id,
          varianceFromTarget: variance,
          strategicImportance: kpi.strategicImportance,
          executiveRelevance: 70,
          departmentsAffected: 1,
        }),
      );
    }

    if (actual !== undefined && typeof kpi.previousActual === "number" && (actual - kpi.previousActual) * sign < 0) {
      signals.push(
        baseSignal({
          id: `kpi-negative-trend-${kpi.id}`,
          type: "Negative trend",
          category: "KPI",
          severity: "Medium",
          title: `Negative trend on ${kpi.label}`,
          description: `${kpi.label} moved the wrong way: ${fmtKpi(kpi.unit, kpi.previousActual)} to ${fmtKpi(kpi.unit, actual)}.`,
          whyItMatters: "Trend deterioration often precedes larger performance misses.",
          owner: kpi.owner ?? "KPI Owner",
          department: kpi.department ?? "Unknown",
          source: kpi.source ?? "KPI Tracker",
          evidence: [`Previous: ${kpi.previousActual}`, `Current: ${actual}`],
          recommendedAction: "Review leading indicators and install weekly intervention checks.",
          confidenceScore: 82,
          relatedRecordId: kpi.id,
          strategicImportance: kpi.strategicImportance,
          executiveRelevance: 73,
          departmentsAffected: 1,
        }),
      );
    }

    if (actual !== undefined && typeof kpi.previousActual === "number" && (actual - kpi.previousActual) * sign > 0) {
      signals.push(
        baseSignal({
          id: `kpi-positive-trend-${kpi.id}`,
          type: "Positive trend",
          category: "KPI",
          severity: "Positive",
          title: `Positive trend on ${kpi.label}`,
          description: `${kpi.label} improved: ${fmtKpi(kpi.unit, kpi.previousActual)} to ${fmtKpi(kpi.unit, actual)}.`,
          whyItMatters: "Trend improvement reinforces confidence in current operating cadence.",
          owner: kpi.owner ?? "KPI Owner",
          department: kpi.department ?? "Unknown",
          source: kpi.source ?? "KPI Tracker",
          evidence: [`Previous: ${kpi.previousActual}`, `Current: ${actual}`],
          recommendedAction: "Maintain the playbook and monitor sustainability.",
          confidenceScore: 80,
          relatedRecordId: kpi.id,
          strategicImportance: kpi.strategicImportance,
          executiveRelevance: 64,
          departmentsAffected: 1,
        }),
      );
    }

    if (!hasTarget) {
      signals.push(
        baseSignal({
          id: `kpi-missing-target-${kpi.id}`,
          type: "Missing target",
          category: "KPI",
          severity: "Medium",
          title: `Missing KPI target: ${kpi.label}`,
          description: "KPI has no target value configured.",
          whyItMatters: "Without target baselines, KPI interpretation lacks governance quality.",
          owner: kpi.owner ?? "KPI Owner",
          department: kpi.department ?? "Unknown",
          source: kpi.source ?? "KPI Tracker",
          evidence: ["Target value is undefined"],
          recommendedAction: "Define target and tolerance threshold for the next cycle.",
          confidenceScore: 94,
          relatedRecordId: kpi.id,
          strategicImportance: kpi.strategicImportance,
          executiveRelevance: 62,
          departmentsAffected: 1,
        }),
      );
    }

    if (isStale(kpi.lastUpdated, 48)) {
      signals.push(
        baseSignal({
          id: `kpi-stale-${kpi.id}`,
          type: "Stale KPI data",
          category: "KPI",
          severity: "Medium",
          title: `Stale KPI data: ${kpi.label}`,
          description: "KPI has not refreshed inside expected freshness window.",
          whyItMatters: "Stale KPI data reduces confidence in executive decisions.",
          owner: kpi.owner ?? "KPI Owner",
          department: kpi.department ?? "Unknown",
          source: kpi.source ?? "KPI Tracker",
          evidence: [`Last updated: ${kpi.lastUpdated ?? "unknown"}`],
          recommendedAction: "Validate data pipeline and force refresh before next decision window.",
          confidenceScore: 86,
          relatedRecordId: kpi.id,
          strategicImportance: kpi.strategicImportance,
          executiveRelevance: 68,
          departmentsAffected: 1,
          staleDataWarning: true,
        }),
      );
    }
  }

  for (const opportunity of data.opportunities) {
    if (isStale(opportunity.lastActivityAt, 24 * 7)) {
      signals.push(
        baseSignal({
          id: `opp-inactive-${opportunity.id}`,
          type: "Opportunity inactive for more than seven days",
          category: "Commercial",
          severity: opportunity.value > 800000 ? "High" : "Medium",
          title: `Inactive opportunity: ${opportunity.account}`,
          description: "No recent activity beyond seven days.",
          whyItMatters: "Inactive opportunities increase slippage and conversion risk.",
          owner: opportunity.owner,
          department: opportunity.department ?? "Commercial",
          source: "CRM Pipeline",
          evidence: [`Last activity: ${opportunity.lastActivityAt ?? "unknown"}`],
          recommendedAction: "Re-engage client sponsor and set immediate next-step meeting.",
          confidenceScore: 88,
          relatedRecordId: opportunity.id,
          financialImpact: opportunity.value,
          strategicImportance: opportunity.strategicImportance,
          executiveRelevance: 80,
          departmentsAffected: 1,
        }),
      );
    }

    if (opportunity.value >= 800000 && !opportunity.nextAction) {
      signals.push(
        baseSignal({
          id: `opp-no-next-action-${opportunity.id}`,
          type: "High-value opportunity without next action",
          category: "Commercial",
          severity: "Critical",
          title: `No next action on high-value deal: ${opportunity.account}`,
          description: "High-value pipeline item has no defined next action.",
          whyItMatters: "Lack of next action can rapidly erode win probability.",
          owner: opportunity.owner,
          department: opportunity.department ?? "Commercial",
          source: "CRM Pipeline",
          evidence: [`Opportunity value: ${opportunity.value}`],
          recommendedAction: "Assign deal owner task with committed client touchpoint within 24 hours.",
          confidenceScore: 92,
          relatedRecordId: opportunity.id,
          financialImpact: opportunity.value,
          strategicImportance: opportunity.strategicImportance,
          executiveRelevance: 92,
          departmentsAffected: 1,
        }),
      );
    }

    if (opportunity.daysInStage > 10) {
      signals.push(
        baseSignal({
          id: `opp-stuck-stage-${opportunity.id}`,
          type: "Opportunity stuck in one stage",
          category: "Commercial",
          severity: "High",
          title: `Opportunity stuck in ${opportunity.stage}: ${opportunity.account}`,
          description: `Opportunity has spent ${opportunity.daysInStage} days in current stage.`,
          whyItMatters: "Stage stagnation implies velocity breakdown in pipeline execution.",
          owner: opportunity.owner,
          department: opportunity.department ?? "Commercial",
          source: "CRM Pipeline",
          evidence: [`Days in stage: ${opportunity.daysInStage}`],
          recommendedAction: "Escalate stage progression blockers and define close plan.",
          confidenceScore: 89,
          relatedRecordId: opportunity.id,
          financialImpact: opportunity.value,
          strategicImportance: opportunity.strategicImportance,
          executiveRelevance: 83,
          departmentsAffected: 1,
        }),
      );
    }

    if (opportunity.previousStage && opportunity.previousStage !== opportunity.stage) {
      signals.push(
        baseSignal({
          id: `opp-moved-forward-${opportunity.id}`,
          type: "Opportunity moved forward",
          category: "Commercial",
          severity: "Positive",
          title: `Opportunity advanced: ${opportunity.account}`,
          description: `Progressed from ${opportunity.previousStage} to ${opportunity.stage}.`,
          whyItMatters: "Forward stage movement improves weighted revenue confidence.",
          owner: opportunity.owner,
          department: opportunity.department ?? "Commercial",
          source: "CRM Pipeline",
          evidence: [`New stage: ${opportunity.stage}`],
          recommendedAction: "Support closure momentum with executive commercial approvals.",
          confidenceScore: 85,
          relatedRecordId: opportunity.id,
          financialImpact: Math.round(opportunity.value * (opportunity.probability / 100)),
          strategicImportance: opportunity.strategicImportance,
          executiveRelevance: 72,
          departmentsAffected: 1,
        }),
      );
    }

    const closeDate = parseDate(opportunity.expectedCloseDate);
    if (closeDate && closeDate < new Date() && opportunity.stage !== "Won" && opportunity.stage !== "Lost") {
      signals.push(
        baseSignal({
          id: `opp-miss-close-${opportunity.id}`,
          type: "Opportunity likely to miss expected close date",
          category: "Commercial",
          severity: "High",
          title: `Likely close-date miss: ${opportunity.account}`,
          description: "Expected close date has passed while deal remains open.",
          whyItMatters: "Close-date misses reduce forecast quality and revenue confidence.",
          owner: opportunity.owner,
          department: opportunity.department ?? "Commercial",
          source: "CRM Pipeline",
          evidence: [`Expected close: ${opportunity.expectedCloseDate}`],
          recommendedAction: "Reforecast immediately and define closure risks for executive review.",
          confidenceScore: 90,
          relatedRecordId: opportunity.id,
          daysOverdue: Math.max(0, daysBetween(closeDate, new Date())),
          financialImpact: opportunity.value,
          strategicImportance: opportunity.strategicImportance,
          executiveRelevance: 86,
          departmentsAffected: 1,
        }),
      );
    }
  }

  for (const line of data.financeLedger) {
    if (line.actual > line.budget) {
      signals.push(
        baseSignal({
          id: `fin-cost-above-budget-${line.id}`,
          type: "Actual cost above budget",
          category: "Finance",
          severity: "High",
          title: `Cost above budget: ${line.category}`,
          description: `Spent ${formatMoney(line.actual)} against a ${formatMoney(line.budget)} budget (+${Math.round(((line.actual - line.budget) / line.budget) * 100)}%).`,
          whyItMatters: "Cost overruns compress cash runway and strategic flexibility.",
          owner: line.owner,
          department: line.department,
          source: "Finance Tracker",
          evidence: [`Variance: ${line.actual - line.budget}`],
          recommendedAction: "Pause discretionary spend and approve corrective budget controls.",
          confidenceScore: 92,
          relatedRecordId: line.id,
          financialImpact: line.actual - line.budget,
          varianceFromTarget: line.actual - line.budget,
          strategicImportance: 84,
          executiveRelevance: 90,
          departmentsAffected: 2,
        }),
      );
    }
  }

  for (const receivable of data.receivables) {
    if (receivable.status === "Overdue") {
      signals.push(
        baseSignal({
          id: `fin-receivable-overdue-${receivable.id}`,
          type: "Receivable overdue",
          category: "Finance",
          severity: receivable.amount > 300000 ? "High" : "Medium",
          title: `Overdue receivable: ${receivable.account}`,
          description: `${formatMoney(receivable.amount)} from ${receivable.account} was due ${receivable.dueDate} and is unpaid.`,
          whyItMatters: "Late collections create cash pressure and forecasting uncertainty.",
          owner: receivable.owner,
          department: "Finance",
          source: "Finance Tracker",
          evidence: [`Due date: ${receivable.dueDate}`, `Amount: ${receivable.amount}`],
          recommendedAction: "Escalate account collection plan and agree payment commitment date.",
          confidenceScore: 88,
          relatedRecordId: receivable.id,
          daysOverdue: Math.max(0, daysBetween(new Date(receivable.dueDate), new Date())),
          financialImpact: receivable.amount,
          strategicImportance: 82,
          executiveRelevance: 84,
          departmentsAffected: 1,
        }),
      );
    }
  }

  const payrollMetric = data.financeMetrics.find((metric) => metric.label === "Payroll Readiness");
  if (payrollMetric && Number(payrollMetric.value.replace("%", "")) < 90) {
    signals.push(
      baseSignal({
        id: "fin-payroll-readiness",
        type: "Payroll readiness issue",
        category: "Finance",
        severity: "Critical",
        title: "Payroll readiness below threshold",
        description: `Payroll readiness currently ${payrollMetric.value}.`,
        whyItMatters: "Payroll readiness risk can become a compliance and people-confidence issue.",
        owner: "Tendai Banda",
        department: "Finance",
        source: "Finance Tracker",
        evidence: [`Payroll readiness: ${payrollMetric.value}`],
        recommendedAction: "Close pending DSA and exception lines before final payroll signoff.",
        confidenceScore: 91,
        relatedRecordId: payrollMetric.id,
        strategicImportance: 95,
        executiveRelevance: 97,
        departmentsAffected: 2,
      }),
    );
  }

  const cashMetric = data.financeMetrics.find((metric) => metric.label === "Cash Position");
  if (cashMetric && cashMetric.delta.toLowerCase().includes("days cover")) {
    const daysCover = Number(cashMetric.delta.split(" ")[0]);
    if (daysCover < 20) {
      signals.push(
        baseSignal({
          id: "fin-cash-risk",
          type: "Cash risk",
          category: "Finance",
          severity: "High",
          title: "Cash runway risk",
          description: `Cash cover is ${daysCover} days.`,
          whyItMatters: "Low liquidity cover increases operational and payment risk.",
          owner: "Tendai Banda",
          department: "Finance",
          source: "Finance Tracker",
          evidence: [`Cash cover: ${cashMetric.delta}`],
          recommendedAction: "Accelerate collections and freeze non-critical disbursements.",
          confidenceScore: 86,
          relatedRecordId: cashMetric.id,
          strategicImportance: 91,
          executiveRelevance: 88,
          departmentsAffected: 2,
        }),
      );
    }
  }

  const approvalsMetric = data.financeMetrics.find((metric) => metric.label === "Pending Approvals");
  if (approvalsMetric) {
    const pending = Number(approvalsMetric.value);
    if (pending > 8) {
      signals.push(
        baseSignal({
          id: "fin-pending-approvals",
          type: "Pending approval above threshold",
          category: "Finance",
          severity: "High",
          title: "Pending approvals above threshold",
          description: `${pending} pending approvals exceed threshold of 8.`,
          whyItMatters: "Approval backlogs delay execution and can distort spend control.",
          owner: "Tanaka Nyemba",
          department: "Executive Office",
          source: "Finance Tracker",
          evidence: [`Pending approvals: ${pending}`],
          recommendedAction: "Run approval-clearing huddle and enforce 48-hour SLA.",
          confidenceScore: 90,
          relatedRecordId: approvalsMetric.id,
          strategicImportance: 85,
          executiveRelevance: 86,
          departmentsAffected: 3,
        }),
      );
    }
  }

  return signals;
}
