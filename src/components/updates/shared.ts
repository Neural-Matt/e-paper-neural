import type { purposes } from "@/server/updates";

// Shapes returned by GET /api/v1/updates and /updates/report.
export type Purpose = (typeof purposes)[number];
export type Status = "on_track" | "at_risk" | "off_track";
export interface Question { key: string; label: string; purpose: Purpose; required: boolean }
export interface Entry {
  id: string; name: string; cadence: Cadence; questions: Question[]; period: string; dueAt: string;
  answers: Record<string, string> | null; status: Status | null; submittedAt: string | null; missing: boolean;
}
export type Cadence = "daily" | "weekly" | "monthly" | "quarterly" | "annual";
export type Audience = "everyone" | "heads" | "unit" | "people";
export interface Template {
  id: string; name: string; cadence: Cadence; dueDay: number; dueTime: string; openDays: number; audience: Audience;
  unitId: string | null; people: string[]; questions: Question[]; active: boolean;
}
export interface Period { templateId: string; name: string; period: string; requested: number; submitted: number; late: number; missing: number }
export interface Updates { mine: Entry[]; templates: Template[]; periods: Period[] }
export interface Report {
  name: string; period: string; requested: number; submitted: number;
  missing: Array<{ person: string; department: string | null; overdue: boolean }>;
  statuses: Array<{ person: string; department: string | null; status: Status | null; late: boolean }>;
  sections: Array<{ purpose: Purpose; entries: Array<{ person: string; department: string | null; question: string; text: string }> }>;
  suggestedActions: Array<{ title: string; ownerId: string; owner: string; because: string; urgent: boolean }>;
}

// The server's lists cannot be imported here, so the types keep these in step with them.
export const purposeLabels: Record<Purpose, string> = {
  achievements: "Achievements", targets: "Results against targets", outstanding: "Still outstanding", blockers: "Blockers", risks: "Risks",
  decisions: "Decisions needed", support: "Support needed", next: "Next period", evidence: "Evidence", other: "Other",
};
export const statusLabels: Record<Status, string> = { on_track: "On track", at_risk: "At risk", off_track: "Off track" };
export const statusChip = (s: Status | null) => (s === "off_track" ? "chip chip-critical" : s === "at_risk" ? "chip chip-warn" : s === "on_track" ? "chip chip-good" : "chip");

export const formatPeriod = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
