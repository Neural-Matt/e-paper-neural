import { DemoDataBundle, DataQualityReport } from "@/data/types";
import { isStale } from "@/lib/date";

export function computeDataQualityReport(data: DemoDataBundle): DataQualityReport {
  const recordsProcessed =
    data.tasks.length +
    data.actions.length +
    data.projects.length +
    data.opportunities.length +
    data.kpis.length +
    data.financeLedger.length +
    data.operationMetrics.length;

  const missingOwners =
    data.tasks.filter((task) => !task.owner).length +
    data.projects.filter((project) => !project.owner).length +
    data.opportunities.filter((opportunity) => !opportunity.owner).length;

  const missingDueDates =
    data.tasks.filter((task) => !task.dueDate).length +
    data.actions.filter((action) => !action.dueDate).length;

  const staleRecords =
    data.tasks.filter((task) => isStale(task.updatedAt, 72)).length +
    data.projects.filter((project) => isStale(project.lastUpdated, 72)).length +
    data.kpis.filter((kpi) => isStale(kpi.lastUpdated, 48)).length;

  const duplicateWarnings = new Set(data.actions.map((action) => action.title.toLowerCase())).size < data.actions.length ? 1 : 0;
  const failedSources = data.dataSources.filter((source) => source.status === "Error").length;

  const penalties = missingOwners * 5 + missingDueDates * 3 + staleRecords * 2 + duplicateWarnings * 5 + failedSources * 8;
  const overallScore = Math.max(0, Math.min(100, 100 - penalties));

  const lastRefreshTime = [...data.dataSources]
    .sort((left, right) => new Date(right.lastRefreshed).getTime() - new Date(left.lastRefreshed).getTime())[0]
    ?.lastRefreshed;

  const warnings: string[] = [];
  const n = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
  if (missingOwners > 0) warnings.push(`${n(missingOwners, "record is", "records are")} missing an owner.`);
  if (missingDueDates > 0) warnings.push(`${n(missingDueDates, "record is", "records are")} missing a due date.`);
  if (staleRecords > 0) warnings.push(`${n(staleRecords, "record is", "records are")} stale and may reduce confidence.`);
  if (failedSources > 0) warnings.push(`${n(failedSources, "source system is", "source systems are")} failing.`);
  if (duplicateWarnings > 0) warnings.push("Potential duplicate actions detected.");

  return {
    lastRefreshTime: lastRefreshTime ?? new Date().toISOString(),
    recordsProcessed,
    missingOwners,
    missingDueDates,
    staleRecords,
    duplicateWarnings,
    failedSources,
    overallScore,
    warnings,
  };
}
