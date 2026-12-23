import { parseCsv } from "@/lib/csv";

export type Cell = string | number | boolean | null;
export interface Sheet { name: string; rows: Cell[][] }

export const MAX_ROWS = 20_000;
const MAX_BYTES = 10 * 1024 * 1024;

/** Excel dates arrive as midnight UTC, so reading them in UTC never shifts the day. */
function fromExcel(cell: unknown): Cell {
  if (!cell || typeof cell !== "object") return null;
  const { value, format, formatId } = cell as { value?: unknown; format?: string; formatId?: number };
  if (value === null || value === undefined) return null;
  if (value instanceof Date) {
    const iso = value.toISOString();
    return value.getUTCFullYear() < 1901 ? iso.slice(11, 16) : iso.slice(0, 10);
  }
  // Excel stores 25% as 0.25.
  if (typeof value === "number" && (format?.includes("%") || formatId === 9 || formatId === 10)) return `${Math.round(value * 1e6) / 1e4}%`;
  return value as Cell;
}

/** One entry per line of the file, blank ones included, so row numbers stay true. */
function csvRows(text: string): string[][] {
  const records: string[] = [];
  let open = "";
  let quotes = 0;
  for (const line of text.replace(/^\uFEFF/, "").split(/\r\n|\n|\r/)) {
    open = quotes % 2 ? `${open}\n${line}` : line;
    quotes += line.split('"').length - 1;
    if (quotes % 2 === 0) records.push(open);
  }
  if (quotes % 2) records.push(open);
  return records.map((r) => parseCsv(r)[0] ?? []);
}

const hasValue = (c: Cell) => c !== null && String(c).trim() !== "";
export const isEmptyRow = (row: Cell[]) => !row.some(hasValue);

export async function readFile(file: File): Promise<Sheet[]> {
  if (file.size > MAX_BYTES) throw new Error("This file is larger than 10 MB. Split it or remove unused sheets, then try again.");
  let sheets: Sheet[];
  if (/\.csv$/i.test(file.name)) sheets = [{ name: file.name.replace(/\.csv$/i, ""), rows: csvRows(await file.text()) }];
  else if (/\.xlsx$/i.test(file.name)) {
    const { default: readXlsxFile } = await import("read-excel-file/browser");
    try {
      sheets = (await readXlsxFile(file, { detailed: true })).map((s) => ({ name: s.sheet, rows: s.cells.map((row) => Array.from(row, fromExcel)) }));
    } catch {
      throw new Error("This file could not be read. Save it again as an .xlsx or CSV file.");
    }
  } else throw new Error("Choose an Excel (.xlsx) or CSV file. Older .xls files need saving as .xlsx first.");
  for (const sheet of sheets) while (sheet.rows.length && isEmptyRow(sheet.rows[sheet.rows.length - 1])) sheet.rows.pop();
  const filled = sheets.filter((s) => s.rows.length);
  if (!filled.length) throw new Error("This file has no data.");
  return filled;
}

/** The first row with at least two filled cells is most likely the header. */
export const guessHeader = (rows: Cell[][]) => Math.max(0, rows.findIndex((r) => r.filter(hasValue).length > 1));

export interface Table { columns: Array<{ at: number; name: string }>; rows: Cell[][]; numbers: number[]; empty: number }
export function tableFrom(sheet: Sheet, header: number): Table {
  const head = sheet.rows[header] ?? [];
  const body = sheet.rows.slice(header + 1);
  const width = body.reduce((w, r) => Math.max(w, r.length), head.length);
  const seen = new Set<string>();
  const columns: Table["columns"] = [];
  for (let at = 0; at < width; at++) {
    const title = String(head[at] ?? "").replace(/\[/g, "(").replace(/\]/g, ")").replace(/\s+/g, " ").trim().slice(0, 90);
    if (!title && !body.some((r) => hasValue(r[at] ?? null))) continue;
    const base = title || `Column ${at + 1}`;
    let name = base;
    for (let n = 2; seen.has(name.toLowerCase()); n++) name = `${base} ${n}`;
    seen.add(name.toLowerCase());
    columns.push({ at, name });
  }
  const rows: Cell[][] = [], numbers: number[] = [];
  let empty = 0;
  body.forEach((row, i) => {
    if (isEmptyRow(row)) empty++;
    else {
      rows.push(row);
      numbers.push(header + i + 2);
    }
  });
  return { columns, rows, numbers, empty };
}
