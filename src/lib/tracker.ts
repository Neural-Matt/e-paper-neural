import { evaluate, FormulaError, formulaFields, parseFormula, toNumber, Value } from "./formula";

export const fieldTypes = ["text", "long", "number", "currency", "percent", "date", "choice", "yesno", "person", "link", "formula"] as const;
export type FieldType = (typeof fieldTypes)[number];
export interface TrackerField { key: string; label: string; type: FieldType; required?: boolean; options?: string[]; min?: number; max?: number; formula?: string; linkTo?: string }
export type Row = Record<string, Value>;
export interface Filter { field: string; op: "is" | "is_not" | "above" | "below" | "blank" | "not_blank"; value?: string }
export type Measure = "count" | "sum" | "average" | "min" | "max";
export interface Widget { id: string; title: string; type: "number" | "bar" | "line" | "pie"; measure: Measure; field?: string; groupBy?: string; filters?: Filter[] }

export const isNumeric = (type: FieldType) => ["number", "currency", "percent"].includes(type);
const isDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;

/** Problems with a tracker's columns, or null when they are usable. */
export function checkFields(fields: TrackerField[]): string | null {
  const labels = new Set<string>(), keys = new Set<string>();
  for (const f of fields) {
    const label = f.label.trim().toLowerCase();
    if (labels.has(label) || keys.has(f.key)) return `Two columns are called "${f.label}".`;
    if (/[[\]]/.test(f.label)) return "Column names cannot contain square brackets.";
    labels.add(label); keys.add(f.key);
    if (f.type === "choice" && !f.options?.length) return `Add the choices for "${f.label}".`;
    if (f.type === "link" && !f.linkTo) return `Choose the tracker "${f.label}" links to.`;
  }
  try { order(fields); } catch (error) { return (error as Error).message; }
  return null;
}

/** Formula columns in the order they must be worked out. Refuses unknown columns and circular formulas. */
function order(fields: TrackerField[]) {
  const byLabel = new Map(fields.map((f) => [f.label.trim().toLowerCase(), f]));
  const done = new Map<string, "open" | "done">(), out: Array<{ field: TrackerField; tree: ReturnType<typeof parseFormula> }> = [];
  const visit = (f: TrackerField) => {
    if (f.type !== "formula" || done.get(f.key) === "done") return;
    if (done.get(f.key) === "open") throw new FormulaError(`The formula for "${f.label}" refers back to itself.`);
    done.set(f.key, "open");
    let tree;
    try { tree = parseFormula(f.formula ?? ""); } catch (error) { throw new FormulaError(`${f.label}: ${(error as Error).message}`); }
    for (const name of formulaFields(tree)) {
      const other = byLabel.get(name.toLowerCase());
      if (!other) throw new FormulaError(`${f.label}: there is no column called "${name}".`);
      visit(other);
    }
    done.set(f.key, "done");
    out.push({ field: f, tree });
  };
  fields.forEach(visit);
  return out;
}

/** Adds formula results to rows. */
export function calculate(fields: TrackerField[], rows: Row[], today: string): Row[] {
  const formulas = order(fields);
  if (!formulas.length) return rows;
  const keyOf = new Map(fields.map((f) => [f.label.trim().toLowerCase(), f.key]));
  return rows.map((row) => {
    const next = { ...row };
    for (const { field, tree } of formulas) next[field.key] = evaluate(tree, (name) => next[keyOf.get(name.toLowerCase())!] ?? null, today);
    return next;
  });
}

/** Cleans one typed or imported value. Returns an error instead of guessing. */
export function cleanValue(field: TrackerField, input: unknown): { value: Value; error?: string } {
  const bad = (error: string) => ({ value: null, error: `${field.label}: ${error}` });
  const text = typeof input === "string" ? input.trim() : input;
  if (text === undefined || text === null || text === "") return field.required ? bad("is required.") : { value: null };
  if (isNumeric(field.type)) {
    const n = typeof text === "number" ? text : toNumber(String(text).replace(/%$/, "").replace(/^(ZMW|K|USD|\$|£|€)\s*/i, ""));
    if (n === null || !Number.isFinite(n)) return bad(`"${String(text).slice(0, 40)}" is not a number.`);
    if (field.min !== undefined && n < field.min) return bad(`must be at least ${field.min}.`);
    if (field.max !== undefined && n > field.max) return bad(`must be at most ${field.max}.`);
    return { value: n };
  }
  if (field.type === "date") {
    const v = String(text).slice(0, 10);
    return isDate(v) ? { value: v } : bad(`"${String(text).slice(0, 40)}" is not a date such as 2027-01-31.`);
  }
  if (field.type === "yesno") {
    const v = String(text).toLowerCase();
    return ["true", "yes", "y", "1"].includes(v) ? { value: true } : ["false", "no", "n", "0"].includes(v) ? { value: false } : bad("must be yes or no.");
  }
  if (field.type === "choice") {
    const match = field.options?.find((o) => o.toLowerCase() === String(text).toLowerCase());
    return match ? { value: match } : bad(`"${String(text).slice(0, 40)}" is not one of the choices.`);
  }
  return String(text).length > 10_000 ? bad("is too long.") : { value: String(text) };
}

/** Suggests a column type from sample values. */
export function guessType(values: unknown[]): Pick<TrackerField, "type" | "options"> {
  const seen = values.filter((v) => v !== null && v !== undefined && String(v).trim() !== "");
  if (!seen.length) return { type: "text" };
  const all = (type: FieldType) => seen.every((v) => !cleanValue({ key: "x", label: "x", type }, v).error);
  if (seen.every((v) => typeof v === "boolean" || /^(yes|no|true|false)$/i.test(String(v).trim()))) return { type: "yesno" };
  if (seen.every((v) => /%$/.test(String(v).trim())) && all("percent")) return { type: "percent" };
  if (seen.every((v) => /^(ZMW|K|USD|\$|£|€)/i.test(String(v).trim())) && all("currency")) return { type: "currency" };
  // Leading zeros mean a code or phone number, not a quantity.
  if (!seen.some((v) => typeof v === "string" && /^\s*[+0]\d/.test(v)) && all("number")) return { type: "number" };
  if (all("date")) return { type: "date" };
  const distinct = [...new Set(seen.map((v) => String(v).trim()))];
  if (seen.length >= 8 && distinct.length <= Math.min(12, seen.length / 3) && distinct.every((d) => d.length <= 40)) return { type: "choice", options: distinct.sort() };
  return { type: seen.some((v) => String(v).length > 120) ? "long" : "text" };
}

export function matches(row: Row, filters: Filter[] = []) {
  return filters.every((f) => {
    const v = row[f.field] ?? null, empty = v === null || v === "";
    if (f.op === "blank") return empty;
    if (f.op === "not_blank") return !empty;
    if (empty) return f.op === "is_not";
    if (f.op === "is" || f.op === "is_not") return (String(v).toLowerCase() === (f.value ?? "").toLowerCase()) === (f.op === "is");
    const a = toNumber(v), b = toNumber(f.value ?? null);
    const c = a !== null && b !== null ? a - b : String(v).localeCompare(f.value ?? "");
    return f.op === "above" ? c > 0 : c < 0;
  });
}

export interface Result { label: string; value: number | null; used: number; missing: number }
/** Summarises rows. `missing` counts rows left out because the value was blank, so a gap is never hidden. */
export function summarise(rows: Row[], w: Pick<Widget, "measure" | "field" | "groupBy" | "filters">, dateGroup = false): Result[] {
  const groups = new Map<string, Row[]>();
  for (const row of rows) {
    if (!matches(row, w.filters)) continue;
    const raw = w.groupBy ? row[w.groupBy] : "Total";
    const label = raw === null || raw === undefined || raw === "" ? "(blank)" : raw === true ? "Yes" : raw === false ? "No" : dateGroup ? String(raw).slice(0, 7) : String(raw);
    groups.set(label, [...(groups.get(label) ?? []), row]);
  }
  if (!w.groupBy && !groups.size) groups.set("Total", []);
  return [...groups].map(([label, list]) => {
    if (w.measure === "count") return { label, value: list.length, used: list.length, missing: 0 };
    const numbers = list.map((r) => toNumber(r[w.field ?? ""] ?? null)).filter((n): n is number => n !== null);
    const sum = numbers.reduce((s, n) => s + n, 0);
    const value = !numbers.length ? null : w.measure === "sum" ? sum : w.measure === "average" ? sum / numbers.length : numbers.reduce((a, b) => (w.measure === "min" ? Math.min(a, b) : Math.max(a, b)));
    return { label, value, used: numbers.length, missing: list.length - numbers.length };
  }).sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
}
