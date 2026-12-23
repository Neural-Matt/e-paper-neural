export const kindLabels = {
  vision: "Vision", mission: "Mission", objective: "Objective", key_result: "Key result", goal: "Goal", plan: "Plan", initiative: "Initiative", milestone: "Milestone", risk: "Risk", benefit: "Benefit",
} as const;
export type Kind = keyof typeof kindLabels;
export const perspectiveLabels = { financial: "Financial", customer: "Customer", internal: "Internal processes", learning: "Learning and growth" } as const;
export type Perspective = keyof typeof perspectiveLabels;
export const statusLabels = { planned: "Planned", on_track: "On track", at_risk: "At risk", off_track: "Off track", achieved: "Achieved", stopped: "Stopped" } as const;
export type Status = keyof typeof statusLabels;
export const statusChip = (s: Status) => (s === "off_track" ? "chip chip-critical" : s === "at_risk" ? "chip chip-warn" : s === "on_track" || s === "achieved" ? "chip chip-good" : "chip");

export interface Facts {
  budget?: number | null; spent?: number | null; currency?: string; unit?: string; start?: number | null; target?: number | null; actual?: number | null;
  likelihood?: number | null; impact?: number | null; mitigation?: string; expected?: string; evidence?: string;
}
/** A row of GET /api/v1/strategy. */
export interface Item {
  id: string; parent_id: string | null; kind: Kind; title: string; description: string; perspective: Perspective | null; owner_id: string | null; owner: string | null; department: string | null;
  starts_on: string | null; ends_on: string | null; status: Status; facts: Facts; kpi_ids: string[]; project_ids: string[]; commitment_ids: string[]; depends_on: string[]; review_on: string | null; version: number;
  kpis: Array<{ name: string; unit: string; target: number | null; value?: number | null; achievement: number | null }>;
  work: Array<{ id: string; title: string; progress: number | null; status: string | null }>;
  hiddenLinks: number; results: number | null; resultsMissing: number; activity: number | null; activityMissing: number;
  reviews: Array<{ by: string | null; detail: { from?: Status; to?: Status; note?: string }; at: string }>;
  can: { edit: boolean };
}
export const itemLink = (id: string) => `/strategy?id=${encodeURIComponent(id)}`;
