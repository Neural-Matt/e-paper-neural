"use client";

import { useExport } from "@/components/data/use-export";
import { ReactNode, useMemo, useState } from "react";
import { Download, Pencil, Plus, Search } from "lucide-react";
import { CollectionKey } from "@/data/types";
import { RecordEditor, EditorTarget } from "@/components/data/RecordEditor";
import { StatusChip } from "@/components/ui/SignalBits";
import { downloadText, toCsv } from "@/lib/csv";
import { formatMoney } from "@/lib/metrics";
import { FieldDef, listRows, schemas } from "@/lib/schemas";
import { cn } from "@/lib/utils";
import { useDemoStore } from "@/state/demo-store";

type Row = Record<string, unknown> & { id: string };

export function formatCell(field: FieldDef, value: unknown): ReactNode {
  if (value === undefined || value === null || value === "") return <span className="text-[var(--ink-3)]">—</span>;
  if (field.format === "money") return formatMoney(Number(value));
  if (field.format === "percent") return `${value}%`;
  if (field.type === "boolean") return value ? "Yes" : "No";
  if (field.type === "date") return new Date(`${String(value).slice(0, 10)}T00:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  if (field.type === "datetime") return new Date(String(value)).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  if (field.key === "status" || field.key === "stage") return <StatusChip status={String(value)} />;
  if (field.type === "number") return Number(value).toLocaleString();
  return String(value);
}

/** Searchable, editable table for any collection. Click a row to edit; "Add" opens a blank form. */
export function RecordTable({
  collection,
  rows,
  title,
  description,
  compact,
  extraColumns,
  toolbar,
}: {
  collection: CollectionKey;
  rows?: Row[];
  title?: string;
  description?: string;
  compact?: boolean;
  extraColumns?: Array<{ label: string; render: (row: Row) => ReactNode }>;
  toolbar?: ReactNode;
}) {
  const { data } = useDemoStore();
  const exporter = useExport();
  const schema = schemas[collection];
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<EditorTarget | null>(null);

  const source = rows ?? (listRows(data, collection) as Row[]);
  const columns = schema.fields.filter((f) => f.list);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return source;
    return source.filter((row) => columns.some((c) => String(row[c.key] ?? "").toLowerCase().includes(q)));
  }, [source, query, columns]);

  return (
    <section className="card overflow-hidden">
      <div className="flex flex-wrap items-center gap-2 border-b border-[var(--line)] px-4 py-3">
        <div className="mr-auto">
          <h3 className="text-sm font-semibold text-[var(--ink-1)]">{title ?? schema.label}</h3>
          {description ? <p className="text-xs text-[var(--ink-3)]">{description}</p> : null}
        </div>
        {toolbar}
        {!compact ? (
          <label className="flex items-center gap-2 rounded-lg border border-[var(--line-strong)] px-2.5 py-1.5">
            <Search className="h-3.5 w-3.5 text-[var(--ink-3)]" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Filter" aria-label={`Filter ${schema.label}`} className="w-32 bg-transparent text-xs outline-none" />
          </label>
        ) : null}
        {exporter.allowed ? (
          <button
            className="btn btn-sm no-print"
            title="Export CSV"
            onClick={() => void exporter.run({ name: schema.label, rows: source.length }, () => downloadText(`${collection}.csv`, toCsv(source, ["id", ...schema.fields.map((f) => f.key)])))}
          >
            <Download className="h-3.5 w-3.5" /> CSV
          </button>
        ) : null}
        <button className="btn btn-sm btn-primary no-print" onClick={() => setEditing({ collection, record: null })}>
          <Plus className="h-3.5 w-3.5" /> Add {schema.singular}
        </button>
      </div>
      <div className="overflow-x-auto">
        <table className="min-w-full text-left text-sm">
          <thead className="bg-[var(--surface-2)] text-[11px] uppercase tracking-wide text-[var(--ink-3)]">
            <tr>
              {columns.map((column) => (
                <th key={column.key} className={cn("px-4 py-2.5 font-semibold", column.type === "number" && "text-right")}>
                  {column.label}
                </th>
              ))}
              {extraColumns?.map((column) => (
                <th key={column.label} className="px-4 py-2.5 font-semibold">
                  {column.label}
                </th>
              ))}
              <th className="w-10" />
            </tr>
          </thead>
          <tbody>
            {filtered.map((row) => (
              <tr key={row.id} className="group cursor-pointer border-t border-[var(--line)] row-hover" onClick={() => setEditing({ collection, record: row })}>
                {columns.map((column, i) => (
                  <td key={column.key} className={cn("px-4 py-2.5 text-[var(--ink-2)]", i === 0 && "font-medium text-[var(--ink-1)]", column.type === "number" && "text-right tabular-nums")}>
                    {formatCell(column, row[column.key])}
                  </td>
                ))}
                {extraColumns?.map((column) => (
                  <td key={column.label} className="px-4 py-2.5 text-[var(--ink-2)]">
                    {column.render(row)}
                  </td>
                ))}
                <td className="px-2 text-right">
                  <Pencil className="ml-auto h-3.5 w-3.5 text-[var(--ink-3)] opacity-0 group-hover:opacity-100" />
                </td>
              </tr>
            ))}
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={columns.length + 2} className="px-4 py-8 text-center text-sm text-[var(--ink-3)]">
                  {source.length === 0 ? `No ${schema.label.toLowerCase()} yet. Add one or import a CSV.` : "Nothing matches that filter."}
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      <RecordEditor target={editing} onClose={() => setEditing(null)} />
    </section>
  );
}
