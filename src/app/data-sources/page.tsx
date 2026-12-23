"use client";

import { useExport } from "@/components/data/use-export";
import { DragEvent, useMemo, useState } from "react";
import { CloudUpload, FileDown, RefreshCw, Upload } from "lucide-react";
import { RecordEditor, EditorTarget } from "@/components/data/RecordEditor";
import { RecordTable } from "@/components/data/RecordTable";
import { PageHeader } from "@/components/ui/PageHeader";
import { MiniBar, ScoreRing, StatusChip } from "@/components/ui/SignalBits";
import { useToast } from "@/components/ui/Toast";
import { CollectionKey } from "@/data/types";
import { downloadText, normalizeHeader, parseCsv, toCsv } from "@/lib/csv";
import { isStale, localDate, localStamp } from "@/lib/date";
import { CollectionSchema, normalizeRecord, schemas } from "@/lib/schemas";
import { cn } from "@/lib/utils";
import { useDemoStore } from "@/state/demo-store";

const collections = Object.keys(schemas) as CollectionKey[];

function mapHeaders(headers: string[], schema: CollectionSchema) {
  return headers.map((h) => {
    const n = normalizeHeader(h);
    return schema.fields.find((f) => normalizeHeader(f.key) === n || normalizeHeader(f.label) === n)?.key ?? (n === "id" ? "id" : null);
  });
}

function detectCollection(headers: string[]): CollectionKey {
  let best: CollectionKey = "actions";
  let bestScore = -1;
  for (const key of collections) {
    // Rank by how many columns match; a match on the table's title column (e.g. "Project", "Account") counts extra.
    const mapped = mapHeaders(headers, schemas[key]);
    const matched = mapped.filter(Boolean).length;
    const titleHit = mapped.includes(schemas[key].fields[0].key) ? 2 : 0;
    const score = matched + titleHit + matched / schemas[key].fields.length / 10;
    if (score > bestScore) {
      best = key;
      bestScore = score;
    }
  }
  return best;
}

function coerce(schema: CollectionSchema, key: string, raw: string): unknown {
  const field = schema.fields.find((f) => f.key === key);
  const value = raw.trim();
  if (!field || value === "") return value === "" ? undefined : value;
  if (field.type === "number") {
    const n = Number(value.replace(/[^0-9.-]/g, ""));
    return Number.isNaN(n) ? undefined : n;
  }
  if (field.type === "boolean") return /^(true|yes|y|1)$/i.test(value);
  if (field.type === "date") {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? value : localDate(d);
  }
  return value;
}

export default function DataSourcesPage() {
  const { pushToast } = useToast();
  const { shared, data, dataQuality, upsertRecord, upsertMany } = useDemoStore();
  const exporter = useExport();
  const [manager, setManager] = useState<CollectionKey>("tasks");
  const [editing, setEditing] = useState<EditorTarget | null>(null);
  const [file, setFile] = useState<{ name: string; rows: string[][] } | null>(null);
  const [target, setTarget] = useState<CollectionKey>("actions");
  const [dragging, setDragging] = useState(false);

  const schema = schemas[target];
  const mapping = useMemo(() => (file ? mapHeaders(file.rows[0], schema) : []), [file, schema]);
  const records = useMemo(() => {
    if (!file) return [];
    return file.rows.slice(1).map((row) => {
      const record: Record<string, unknown> = { ...schema.defaults() };
      row.forEach((cell, i) => {
        const key = mapping[i];
        if (key) {
          const v = coerce(schema, key, cell);
          if (v !== undefined) record[key] = v;
        }
      });
      return record;
    });
  }, [file, mapping, schema]);
  const missingRequired = schema.fields.filter((f) => f.required && !mapping.includes(f.key));

  const readFile = async (f: File) => {
    if (!/\.csv$/i.test(f.name) && f.type !== "text/csv") {
      pushToast("Please choose a .csv file (export Excel sheets as CSV first)", { tone: "error" });
      return;
    }
    const rows = parseCsv(await f.text());
    if (rows.length < 2) {
      pushToast("That file has no data rows", { tone: "error" });
      return;
    }
    setFile({ name: f.name, rows });
    setTarget(detectCollection(rows[0]));
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const f = e.dataTransfer.files?.[0];
    if (f) void readFile(f);
  };

  const runImport = () => {
    const normalized = records.map((r) => normalizeRecord(target, r));
    const count = upsertMany(target, normalized as never);
    const sourceName = `CSV: ${file?.name}`;
    const existing = data.dataSources.find((s) => s.name === sourceName);
    upsertRecord("dataSources", {
      id: existing?.id ?? "",
      name: sourceName,
      status: "Healthy",
      lastRefreshed: localStamp(),
      records: count,
      owner: "Manual upload",
      frequency: "Manual",
      health: 100,
      expectedFreshnessHours: 24 * 30,
    });
    pushToast(`Imported ${count} ${schema.label.toLowerCase()}. Signals and health updated`);
    setFile(null);
    setManager(target);
  };

  return (
    <div className="space-y-5">
      <PageHeader title="Data & imports" description="Bring data in, keep it fresh, and edit any record the dashboard uses." />

      <section className="grid gap-5 xl:grid-cols-3">
        <article className="card card-pad">
          <p className="text-sm font-semibold">Data quality</p>
          <div className="mt-4 flex items-center gap-5">
            <ScoreRing score={dataQuality.overallScore} label="Data quality" size={96} />
            <dl className="grid flex-1 grid-cols-2 gap-x-3 gap-y-2 text-xs">
              {[
                ["Records", dataQuality.recordsProcessed],
                ["Stale", dataQuality.staleRecords],
                ["No owner", dataQuality.missingOwners],
                ["No due date", dataQuality.missingDueDates],
                ["Failed sources", dataQuality.failedSources],
                ["Duplicates", dataQuality.duplicateWarnings],
              ].map(([label, value]) => (
                <div key={String(label)}>
                  <dt className="text-[var(--ink-3)]">{label}</dt>
                  <dd className="text-base font-semibold tabular-nums">{value}</dd>
                </div>
              ))}
            </dl>
          </div>
          {dataQuality.warnings.length ? (
            <ul className="mt-4 space-y-1.5">
              {dataQuality.warnings.map((w) => (
                <li key={w} className="rounded-lg bg-[var(--warn-soft)] px-3 py-1.5 text-xs text-[var(--warn-ink)]">
                  {w}
                </li>
              ))}
            </ul>
          ) : null}
        </article>

        <article
          className={cn("card card-pad xl:col-span-2", dragging && "border-[var(--accent)] bg-[var(--accent-soft)]")}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-sm font-semibold">Import from CSV</p>
              <p className="text-xs text-[var(--ink-3)]">Drop a file anywhere on this card. Columns are matched automatically by name.</p>
            </div>
            <select aria-label="Download template for" className="input w-auto py-1.5 text-xs" value="" onChange={(e) => {
              const key = e.target.value as CollectionKey;
              if (!key) return;
              downloadText(`${key}-template.csv`, toCsv([], schemas[key].fields.map((f) => f.key)));
            }}>
              <option value="">Download a template...</option>
              {collections.map((c) => (
                <option key={c} value={c}>
                  {schemas[c].label}
                </option>
              ))}
            </select>
          </div>

          {!file ? (
            <label className="mt-4 flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-[var(--line-strong)] bg-[var(--surface-2)] px-6 py-10 text-center hover:border-[var(--accent)]">
              <CloudUpload className="h-8 w-8 text-[var(--ink-3)]" />
              <p className="mt-2 text-sm font-medium">Drop a CSV here or click to choose</p>
              <p className="mt-1 text-xs text-[var(--ink-3)]">Projects, deals, actions, KPIs, budget lines, receivables and more</p>
              <input type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => e.target.files?.[0] && void readFile(e.target.files[0])} />
            </label>
          ) : (
            <div className="mt-4 space-y-3">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="font-medium">{file.name}</span>
                <span className="text-[var(--ink-3)]">· {file.rows.length - 1} rows · import into</span>
                <select aria-label="Import target" className="input w-auto py-1 text-sm" value={target} onChange={(e) => setTarget(e.target.value as CollectionKey)}>
                  {collections.map((c) => (
                    <option key={c} value={c}>
                      {schemas[c].label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {file.rows[0].map((h, i) => (
                  <span key={`${h}-${i}`} className={cn("chip", mapping[i] ? "chip-good" : "")} title={mapping[i] ? `Maps to ${mapping[i]}` : "Ignored"}>
                    {h} {mapping[i] ? `→ ${mapping[i]}` : "(ignored)"}
                  </span>
                ))}
              </div>
              {missingRequired.length ? (
                <p className="text-xs text-[var(--critical-ink)]">Missing required column: {missingRequired.map((f) => f.label).join(", ")}</p>
              ) : null}
              <div className="overflow-x-auto rounded-xl border border-[var(--line)]">
                <table className="min-w-full text-left text-xs">
                  <thead className="bg-[var(--surface-2)] text-[var(--ink-3)]">
                    <tr>
                      {schema.fields.filter((f) => mapping.includes(f.key)).map((f) => (
                        <th key={f.key} className="px-3 py-2 font-semibold">
                          {f.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {records.slice(0, 5).map((r, i) => (
                      <tr key={i} className="border-t border-[var(--line)]">
                        {schema.fields.filter((f) => mapping.includes(f.key)).map((f) => (
                          <td key={f.key} className="px-3 py-2">
                            {String(r[f.key] ?? "")}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="flex gap-2">
                <button className="btn btn-primary" disabled={missingRequired.length > 0} onClick={runImport}>
                  <Upload className="h-4 w-4" /> Import {records.length} rows
                </button>
                <button className="btn" onClick={() => setFile(null)}>
                  Cancel
                </button>
              </div>
            </div>
          )}
        </article>
      </section>

      <section>
        <h3 className="mb-3 text-sm font-semibold">Source systems</h3>
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {data.dataSources.map((source) => {
            const stale = isStale(source.lastRefreshed, source.expectedFreshnessHours ?? 24);
            return (
              <article key={source.id} className="card card-pad">
                <div className="flex items-start justify-between gap-2">
                  <button className="text-left text-sm font-semibold hover:underline" onClick={() => setEditing({ collection: "dataSources", record: source as never })}>
                    {source.name}
                  </button>
                  <StatusChip status={source.status} />
                </div>
                <p className={cn("mt-1 text-xs", stale ? "text-[var(--warn-ink)]" : "text-[var(--ink-3)]")}>
                  Refreshed {new Date(source.lastRefreshed).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
                  {stale ? " · overdue for refresh" : ""}
                </p>
                <div className="mt-3">
                  <MiniBar value={source.health} />
                </div>
                <div className="mt-2 flex items-center justify-between text-xs text-[var(--ink-3)]">
                  <span>
                    {source.records.toLocaleString()} records · {source.frequency} · {source.owner}
                  </span>
                  <button
                    className="btn btn-ghost btn-sm"
                    onClick={() => {
                      upsertRecord("dataSources", { ...source, status: "Healthy", lastRefreshed: localStamp(), health: Math.max(source.health, 90) });
                      pushToast(`${source.name} marked as refreshed`, { action: { label: "Undo", onClick: () => upsertRecord("dataSources", source) } });
                    }}
                  >
                    <RefreshCw className="h-3.5 w-3.5" /> Mark refreshed
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">Data manager</h3>
          {exporter.allowed ? (
            <button className="btn btn-sm" onClick={() => void exporter.run({ name: "Everything I can see", rows: shared?.records.length ?? 0 }, () => downloadText(`titan-workspace-${localDate()}.json`, JSON.stringify(data, null, 2), "application/json"))}>
            <FileDown className="h-3.5 w-3.5" /> Back up everything (JSON)
          </button>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {collections.map((c) => (
            <button key={c} onClick={() => setManager(c)} className={cn("chip px-3 py-1 text-xs", manager === c ? "bg-[var(--ink-1)] text-white" : "hover:bg-[#e2e5ea]")}>
              {schemas[c].label} <span className={manager === c ? "text-slate-300" : "text-[var(--ink-3)]"}>{(data[c] as unknown[]).length}</span>
            </button>
          ))}
        </div>
        <RecordTable key={manager} collection={manager} />
      </section>

      <RecordEditor target={editing} onClose={() => setEditing(null)} />
    </div>
  );
}
