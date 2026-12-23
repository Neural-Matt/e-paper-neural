import { DemoDataBundle, Signal } from "@/data/types";
import { formatMoney, HealthSummary } from "@/lib/metrics";

export interface LocalBrief {
  headline: string;
  risk: string;
  priorities: Array<{ text: string; signal?: Signal }>;
}

/** Deterministic morning brief so the page is useful with no AI provider configured. */
export function buildLocalBrief(data: DemoDataBundle, signals: Signal[], health: HealthSummary, reviewed: string[]): LocalBrief {
  const weakest = health.dimensions.filter((d) => d.score !== null).sort((a, b) => a.score! - b.score!)[0];
  const risks = signals.filter((s) => s.severity !== "Positive");
  const open = risks.filter((s) => !reviewed.includes(s.id));
  const lead = open[0] ?? risks[0];
  const critical = risks.filter((s) => s.severity === "Critical").length;
  const overdueActions = data.actions.filter((a) => a.status === "Overdue" || a.status === "Blocked").length;

  const headline =
    (weakest
      ? `${data.organisationName} scores ${health.overall}/100 (${health.status.toLowerCase()}). ${weakest.label} is the weakest area (${weakest.score}): ${weakest.driver}. `
      : `There is not enough data to score ${data.organisationName} yet. `) +
    `${critical} critical ${critical === 1 ? "risk" : "risks"} and ${overdueActions} stuck ${overdueActions === 1 ? "commitment" : "commitments"} need attention.`;

  const risk = lead
    ? `Biggest risk: ${lead.title}. ${lead.description}${lead.financialImpact ? ` Exposure ${formatMoney(lead.financialImpact)}.` : ""}`
    : "No material risks detected today.";

  // One priority per underlying record and recommendation, so the list never repeats itself.
  const seen = new Set<string>();
  const priorities = open
    .filter((s) => {
      const key = s.relatedRecordId || s.recommendedAction;
      if (seen.has(key) || seen.has(s.recommendedAction)) return false;
      seen.add(key);
      seen.add(s.recommendedAction);
      return true;
    })
    .slice(0, 3)
    .map((s) => {
      const subject = s.title.includes(":") ? s.title.split(":").slice(1).join(":").trim() : s.title;
      const owner = s.owner === "Unassigned" ? "assign an owner" : s.owner;
      return { text: `${subject}: ${s.recommendedAction.replace(/\.$/, "")} (${owner})`, signal: s };
    });

  return { headline, risk, priorities };
}

export function greeting(name: string) {
  const hour = new Date().getHours();
  const first = name.split(" ")[0];
  return `${hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening"}, ${first}`;
}
