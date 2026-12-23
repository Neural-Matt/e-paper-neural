import { formatDay } from "@/components/commitments/shared";
import type { Value } from "@/lib/formula";
import { Filter, isNumeric, matches, Row, TrackerField, Widget } from "@/lib/tracker";
import type { Level } from "@/server/trackers";
import type { WorkspacePayload } from "@/state/shared-sync";
import { money, num } from "./ui";

// Shapes returned by GET /api/v1/trackers.
export type Audience = "private" | "unit" | "everyone";
export interface TrackerSummary { id: string; name: string; description: string; audience: Audience; unit: string | null; archivedAt: string | null; updatedAt: string; columns: number; level: Level; rows: number; lastChange: string | null }
export interface Rule extends Filter { colour: "good" | "warn" | "critical" }
export interface TrackerDef {
  name: string; description: string; fields: TrackerField[]; widgets: Widget[]; rules: Rule[]; keyField: string | null;
  audience: Audience; unitId: string | null; audienceEdits: boolean; people: Array<{ id: string; level: Level }>;
}
export interface Tracker extends TrackerDef { id: string; version: number; archived: boolean; level: Level }
export interface TrackerRow { id: string; data: Row; version: number; updatedAt: string; updatedBy: string | null }
export type Links = Record<string, Array<{ id: string; label: string }>>;
export interface TrackerData { tracker: Tracker; rows: TrackerRow[]; links: Links }

export const levelLabels: Record<Level, string> = { view: "Can view", edit: "Can edit", manage: "Manages" };
export const emptyDef: TrackerDef = { name: "", description: "", fields: [], widgets: [], rules: [], keyField: null, audience: "private", unitId: null, audienceEdits: false, people: [] };

export const canCreate = (shared: WorkspacePayload) =>
  (shared.member.permissions.resources.work?.write ?? "none") !== "none" && shared.member.permissions.resources.people?.read === "all";

export const isBlank = (v: Value | undefined) => v === null || v === undefined || v === "";

/** A cell as words. Blank is shown as a dash, never as zero. */
export function show(field: TrackerField, value: Value | undefined, currency: string, links?: Links): string {
  if (isBlank(value)) return "—";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "number") return field.type === "currency" ? money(value, currency) : field.type === "percent" ? `${num(value)}%` : num(value);
  const text = String(value);
  if (field.type === "date" || (field.type === "formula" && /^\d{4}-\d{2}-\d{2}$/.test(text))) return formatDay(text);
  if (field.linkTo) return links?.[field.key]?.find((l) => l.id === text)?.label ?? "Linked row not available";
  return text;
}

export const titleOf = (fields: TrackerField[], data: Row, currency: string, links?: Links) => show(fields[0], data[fields[0].key], currency, links);

const toneRank = { critical: 3, warn: 2, good: 1 };
export const toneLabels = { critical: "Act", warn: "Watch", good: "Good" };
export const toneRows = { critical: "bg-[var(--critical-soft)]", warn: "bg-[var(--warn-soft)]", good: "bg-[var(--good-soft)]" };
/** The most serious colour rule a row matches. */
export function toneOf(data: Row, rules: Rule[]) {
  return rules.filter((r) => matches(data, [r])).sort((a, b) => toneRank[b.colour] - toneRank[a.colour])[0]?.colour;
}

export const choiceFields = (fields: TrackerField[]) => fields.filter((f) => f.type === "choice");
export const dateFields = (fields: TrackerField[]) => fields.filter((f) => f.type === "date");
export const measurable = (fields: TrackerField[]) => fields.filter((f) => isNumeric(f.type) || f.type === "formula");

/** Keys are never reused: a removed column's old values stay in the database. */
export function newKey(label: string, taken: Iterable<string>) {
  const used = new Set(taken);
  const base = label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^[^a-z]+|_+$/g, "").slice(0, 30) || "column";
  let key: string;
  do key = `${base}_${Math.random().toString(36).slice(2, 6)}`;
  while (used.has(key));
  return key;
}

export const definitionOf = (t: Tracker): TrackerDef => ({
  name: t.name, description: t.description, fields: t.fields, widgets: t.widgets, rules: t.rules, keyField: t.keyField,
  audience: t.audience, unitId: t.unitId, audienceEdits: t.audienceEdits, people: t.people,
});
