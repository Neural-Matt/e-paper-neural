import { normalizeHeader } from "./csv";

export type FileCell = string | number | boolean | null;
export type FileRow = { row: number } & Record<string, FileCell>;
export interface KpiFile { departments: FileRow[]; kpis: FileRow[]; figures: FileRow[] }
export const sheetNames = { departments: "Departments", kpis: "KPIs", figures: "Past figures" } as const;

// Headings are compared without spaces, capitals or punctuation.
const headings: Record<keyof KpiFile, Record<string, string[]>> = {
  departments: { name: ["department", "departmentname"], others: ["shortorothernames", "othernames", "shortname", "shortnames"], parent: ["partofifitsitsinsideanother", "partof", "parentdepartment"], head: ["headofdepartment", "head"], headEmail: ["headsemail", "heademail"] },
  kpis: {
    name: ["kpiname", "kpi"], department: ["department"], unit: ["unit"], direction: ["betterwhen", "direction"], frequency: ["howoften", "frequency"], target: ["target"], amber: ["amberlimit", "amber"], owner: ["owner"], ownerEmail: ["ownersemail", "owneremail"],
    definition: ["whatitmeasures", "definition"], formula: ["howitisworkedout", "formula"], source: ["wherethefigurecomesfrom", "source"],
  },
  figures: { name: ["kpiname", "kpi"], department: ["department"], date: ["datelastdayoftheperiod", "date", "period"], value: ["figure", "value", "actual"], note: ["note", "notes"] },
};
const needs: Record<keyof KpiFile, string[]> = { departments: ["name"], kpis: ["name", "target"], figures: ["name", "value"] };

/** Finds the three lists by their column headings, so sheets can be renamed and CSV files work too. */
export function readKpiFile(sheets: Array<{ name: string; rows: FileCell[][] }>): KpiFile {
  const found: KpiFile = { departments: [], kpis: [], figures: [] };
  for (const sheet of sheets) {
    for (let at = 0; at < Math.min(10, sheet.rows.length); at++) {
      const titles = sheet.rows[at].map((c) => normalizeHeader(String(c ?? "")));
      const columns = (kind: keyof KpiFile) => Object.entries(headings[kind]).map(([key, names]) => [key, titles.findIndex((t) => names.includes(t))] as const).filter(([, i]) => i >= 0);
      const isKpi = titles.some((t) => headings.kpis.name.includes(t));
      const kind = (["kpis", "figures", "departments"] as const).find((k) => (k !== "departments" || !isKpi) && needs[k].every((need) => columns(k).some(([key]) => key === need)));
      if (!kind) continue;
      const use = columns(kind);
      sheet.rows.slice(at + 1).forEach((cells, i) => {
        const row = Object.fromEntries(use.map(([key, n]) => [key, cells[n] ?? null]));
        if (Object.values(row).every((v) => v === null || String(v).trim() === "") || /^example:/i.test(String(row.name ?? "").trim())) return;
        found[kind].push({ ...row, row: at + i + 2 });
      });
      break;
    }
  }
  return found;
}
