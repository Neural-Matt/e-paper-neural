import { downloadText, toCsv } from "@/lib/csv";
import type { Value } from "@/lib/formula";
import { isNumeric, TrackerField } from "@/lib/tracker";
import { isBlank, Links, show, TrackerRow } from "./shared";

/** Numbers and dates stay as they are so a spreadsheet can add and sort them. */
function raw(field: TrackerField, value: Value | undefined, links: Links): string | number {
  if (isBlank(value)) return "";
  if (typeof value === "number") return value;
  if (typeof value === "boolean") return value ? "Yes" : "No";
  return field.linkTo ? show(field, value, "", links) : String(value);
}

const fileName = (name: string) => name.replace(/[^\p{L}\p{N} _-]/gu, "").trim() || "tracker";
/** Stops a spreadsheet treating typed text as a formula. */
const safe = (v: string | number) => (typeof v === "string" && /^[=+\-@\t\r]/.test(v) ? `'${v}` : v);

export function exportCsv(name: string, fields: TrackerField[], rows: TrackerRow[], links: Links) {
  const keys = fields.map((f) => f.key);
  const header = Object.fromEntries(fields.map((f) => [f.key, safe(f.label)]));
  const body = rows.map((r) => Object.fromEntries(fields.map((f) => [f.key, safe(raw(f, r.data[f.key], links))])));
  const csv = toCsv([header, ...body], keys);
  // toCsv writes the column keys first; the row of names above replaces them.
  downloadText(`${fileName(name)}.csv`, `\uFEFF${csv.slice(csv.indexOf("\n") + 1)}`);
}

export async function exportExcel(name: string, fields: TrackerField[], rows: TrackerRow[], links: Links) {
  const { default: writeXlsxFile } = await import("write-excel-file/browser");
  const data = [
    fields.map((f) => ({ value: f.label, type: String, fontWeight: "bold" as const })),
    ...rows.map((r) =>
      fields.map((f) => {
        const v = raw(f, r.data[f.key], links);
        if (v === "") return null;
        if (typeof v === "number") return { value: v, type: Number, ...(isNumeric(f.type) && f.type !== "number" ? { format: "#,##0.00" } : {}) };
        if (f.type === "date" && /^\d{4}-\d{2}-\d{2}$/.test(v)) return { value: new Date(`${v}T00:00:00Z`), type: Date, format: "yyyy-mm-dd" };
        // Written as a text cell, so it is never run as a formula.
        return { value: v, type: String };
      }),
    ),
  ];
  await writeXlsxFile(data, { columns: fields.map(() => ({ width: 18 })) }).toFile(`${fileName(name)}.xlsx`);
}
