import type { BriefContent } from "@/server/briefs";

// Shapes returned by GET /api/v1/briefs.
export interface EditionSummary { id: string; title: string; period: string; createdAt: string; mine: boolean; reader: string; scheduleId: string }
export interface Schedule { id: string; name: string; cadence: Cadence; dueDay: number; time: string; recipients: string[]; sections: string[]; department: string | null; active: boolean; canEdit: boolean }
export interface BriefList { editions: EditionSummary[]; schedules: Schedule[] }
export interface Edition extends Omit<EditionSummary, "scheduleId"> { content: Omit<BriefContent, "index">; sharedWith: string[] }

export type Cadence = "daily" | "weekly" | "monthly" | "quarterly" | "annual";
export const cadenceLabels: Record<Cadence, string> = { daily: "Every working day", weekly: "Every week", monthly: "Every month", quarterly: "Every quarter", annual: "Every year" };
export const weekdays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
// The section names in src/server/briefs.ts, which is server code and cannot be imported here.
export const sectionLabels: Record<string, string> = { finance: "Financial performance", commercial: "Commercial performance", operations: "Operational performance", people: "People and workforce", strategy: "Strategic initiatives", projects: "Projects", risks: "Emerging risks", issues: "Flagged issues", decisions: "Pending decisions", approvals: "Pending approvals", overdue: "Overdue commitments", messages: "Important communications", deadlines: "Upcoming deadlines", documents: "Documents" };

export function scheduleWhen(s: Pick<Schedule, "cadence" | "dueDay" | "time">) {
  if (s.cadence === "daily") return `Every working day at ${s.time}`;
  if (s.cadence === "weekly") return `Every ${weekdays[s.dueDay] ?? "week"} at ${s.time}`;
  const months = s.cadence === "quarterly" ? " of January, April, July and October" : s.cadence === "annual" ? " of January" : "";
  return `${cadenceLabels[s.cadence]}, day ${Math.max(s.dueDay, 1)}${months}, at ${s.time}`;
}
