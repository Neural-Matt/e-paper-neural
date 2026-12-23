import { formatDay } from "@/components/commitments/shared";
import { num } from "@/components/trackers/ui";
import type { Rating } from "@/lib/rating";
import type { listKpis, listScorecards, Measured } from "@/server/kpis";
import type { WorkspacePayload } from "@/state/shared-sync";

// Shapes returned by GET /api/v1/kpis and /scorecards.
export type KpiItem = Omit<Awaited<ReturnType<typeof listKpis>>[number], "readings" | "now"> & { now: Measured; readings: Reading[] };
export interface Reading { period: string; value: number; target: number; amber: number; note: string; evidence: string; origin: "manual" | "tracker"; enteredAt: string; enteredBy: string | null; validatedBy: string | null }
export type Scorecard = Awaited<ReturnType<typeof listScorecards>>[number];

export const frequencies = ["daily", "weekly", "monthly", "quarterly", "annual"] as const;
export const frequencyLabels: Record<string, string> = { daily: "Daily", weekly: "Weekly", monthly: "Monthly", quarterly: "Quarterly", annual: "Annual" };
export const ratingLabels: Record<Rating, string> = { green: "On target", amber: "Close to target", red: "Below the limit" };
export const ratingChip: Record<Rating, string> = { green: "chip chip-good", amber: "chip chip-warn", red: "chip chip-critical" };

export const figure = (value: number | null | undefined, unit: string) => (value === null || value === undefined ? "—" : `${num(value)}${unit === "%" ? "%" : unit ? ` ${unit}` : ""}`);

export function periodLabel(period: string, frequency: string) {
  const [y, m] = period.split("-").map(Number);
  if (frequency === "annual") return String(y);
  if (frequency === "quarterly") return `Q${Math.floor((m - 1) / 3) + 1} ${y}`;
  if (frequency === "monthly") return new Date(Date.UTC(y, m - 1, 15)).toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });
  return frequency === "weekly" ? `Week of ${formatDay(period)}` : formatDay(period);
}

export const mayWriteKpis = (shared: WorkspacePayload) => (shared.member.permissions.resources.performance?.write ?? "none") !== "none";
export const departmentsOf = (shared: WorkspacePayload) => [...new Set([...shared.units.map((u) => u.name), ...shared.members.map((m) => m.department)].filter(Boolean))].sort();
export const myDepartment = (shared: WorkspacePayload) => ((shared.member.permissions.resources.performance?.write ?? "none") === "department" ? (shared.members.find((m) => m.id === shared.member.id)?.department ?? "") : "");

export { rate as ratingOf } from "@/lib/rating";
