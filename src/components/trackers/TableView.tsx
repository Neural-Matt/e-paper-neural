"use client";

import { useState } from "react";
import { FormError, useSubmit } from "@/components/account/AccountShell";
import { EmptyRow } from "@/components/admin/shared";
import { toNumber } from "@/lib/formula";
import { cn } from "@/lib/utils";
import { api } from "@/state/shared-sync";
import { FieldInput } from "./FieldInput";
import { isBlank, Links, show, toneLabels, toneOf, toneRows, Tracker, TrackerRow } from "./shared";
import { More, plural } from "./ui";

const PAGE = 200;

interface Props {
  tracker: Tracker; rows: TrackerRow[]; links: Links; people: string[]; currency: string; canEdit: boolean;
  onOpen: (row: TrackerRow) => void; onNew: (values?: Record<string, string>) => void; onChanged: () => Promise<void>; onDelete: (ids: string[]) => Promise<void>;
}

/** A one-line form for the usual case; everything else is under "All columns". */
function QuickAdd({ tracker, links, people, onNew, onChanged }: Pick<Props, "tracker" | "links" | "people" | "onNew" | "onChanged">) {
  const inputs = tracker.fields.filter((f) => f.type !== "formula");
  const first = inputs.filter((f, i) => i < 3 || f.required);
  const [values, setValues] = useState<Record<string, string>>({});
  const { busy, error, run } = useSubmit();
  return (
    <More label="Quick add">
      <form
        className="grid items-end gap-2 sm:grid-cols-2 lg:grid-cols-4"
        onSubmit={(e) => {
          e.preventDefault();
          const data = Object.fromEntries(Object.entries(values).filter(([, v]) => v !== ""));
          if (!Object.keys(data).length) return;
          void run(async () => {
            await api("/api/v1/trackers/rows", "POST", { trackerId: tracker.id, rows: [{ data }] });
            setValues({});
            await onChanged();
          });
        }}
      >
        {first.map((f) => <FieldInput key={f.key} field={f} links={links} people={people} value={values[f.key] ?? ""} onChange={(v) => setValues((all) => ({ ...all, [f.key]: v }))} />)}
        <div className="flex flex-wrap gap-2">
          <button type="submit" className="btn btn-primary" disabled={busy}>Add</button>
          {inputs.length > first.length ? <button type="button" className="btn" onClick={() => onNew(values)}>All columns</button> : null}
        </div>
      </form>
      <FormError message={error} />
    </More>
  );
}

function Bulk({ tracker, links, people, chosen, onChanged, onDelete, clear }: Pick<Props, "tracker" | "links" | "people" | "onChanged" | "onDelete"> & { chosen: TrackerRow[]; clear: () => void }) {
  const inputs = tracker.fields.filter((f) => f.type !== "formula");
  const [key, setKey] = useState(inputs[0]?.key ?? "");
  const [value, setValue] = useState("");
  const { busy, error, run } = useSubmit();
  const field = inputs.find((f) => f.key === key);
  if (!field) return null;
  return (
    <div className="card card-pad space-y-2">
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!window.confirm(`Set "${field.label}" to ${value === "" ? "blank" : `"${value}"`} on ${plural(chosen.length, "row")}?`)) return;
          void run(async () => {
            await api("/api/v1/trackers/rows", "POST", { trackerId: tracker.id, rows: chosen.map((r) => ({ id: r.id, version: r.version, data: { [key]: value } })) });
            await onChanged();
            clear();
          });
        }}
      >
        <p className="self-center text-sm font-medium">{plural(chosen.length, "row")} selected</p>
        <label className="text-xs font-medium text-[var(--ink-2)]">
          Change column
          <select className="input mt-1" value={key} onChange={(e) => { setKey(e.target.value); setValue(""); }}>
            {inputs.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
          </select>
        </label>
        <FieldInput key={key} field={{ ...field, required: false }} links={links} people={people} value={value} onChange={setValue} />
        <button type="submit" className="btn btn-primary" disabled={busy}>Apply</button>
        <button type="button" className="btn" disabled={busy} onClick={() => void run(async () => { await onDelete(chosen.map((r) => r.id)); clear(); })}>Delete</button>
        <button type="button" className="btn btn-ghost" onClick={clear}>Clear selection</button>
      </form>
      <FormError message={error} />
    </div>
  );
}

export function TableView(props: Props) {
  const { tracker, rows, links, currency, canEdit, onOpen } = props;
  const [sort, setSort] = useState<{ key: string; down: boolean } | null>(null);
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());

  const sorted = sort
    ? [...rows].sort((a, b) => {
        const x = a.data[sort.key], y = b.data[sort.key];
        if (isBlank(x) || isBlank(y)) return Number(isBlank(x)) - Number(isBlank(y)); // blanks stay last
        const n = toNumber(x), m = toNumber(y);
        const c = n !== null && m !== null ? n - m : String(x).localeCompare(String(y), undefined, { numeric: true });
        return sort.down ? -c : c;
      })
    : rows;
  const pages = Math.max(1, Math.ceil(sorted.length / PAGE));
  const at = Math.min(page, pages - 1);
  const shown = sorted.slice(at * PAGE, (at + 1) * PAGE);
  const chosen = rows.filter((r) => selected.has(r.id));
  const tick = (ids: string[], on: boolean) => {
    const next = new Set(selected);
    ids.forEach((id) => (on ? next.add(id) : next.delete(id)));
    setSelected(next);
  };

  return (
    <div className="space-y-3">
      {canEdit ? <QuickAdd {...props} /> : null}
      {canEdit && chosen.length ? <Bulk {...props} chosen={chosen} clear={() => setSelected(new Set())} /> : null}
      {canEdit && chosen.length > 0 && chosen.length < rows.length ? <button type="button" className="btn btn-sm" onClick={() => tick(rows.map((r) => r.id), true)}>Select all {rows.length.toLocaleString("en-GB")} rows</button> : null}
      <div className="card overflow-hidden">
        <div className="max-h-[70vh] overflow-auto">
          <table className="min-w-full text-left text-sm">
            <caption className="sr-only">{tracker.name}</caption>
            <thead className="sticky top-0 bg-[var(--surface-2)] text-[11px] uppercase tracking-wide text-[var(--ink-3)]">
              <tr>
                {canEdit ? (
                  <th scope="col" className="w-8 px-3 py-2">
                    <input type="checkbox" aria-label="Select all rows on this page" checked={shown.length > 0 && shown.every((r) => selected.has(r.id))} onChange={(e) => tick(shown.map((r) => r.id), e.target.checked)} />
                  </th>
                ) : null}
                {tracker.fields.map((f) => (
                  <th key={f.key} scope="col" className="whitespace-nowrap px-3 py-2 font-semibold" aria-sort={sort?.key === f.key ? (sort.down ? "descending" : "ascending") : undefined}>
                    <button type="button" className="uppercase" onClick={() => setSort(sort?.key !== f.key ? { key: f.key, down: false } : sort.down ? null : { key: f.key, down: true })}>
                      {f.label} <span aria-hidden>{sort?.key === f.key ? (sort.down ? "↓" : "↑") : ""}</span>
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => {
                const tone = toneOf(r.data, tracker.rules);
                return (
                  <tr key={r.id} className={cn("border-t border-[var(--line)]", tone ? toneRows[tone] : "row-hover")}>
                    {canEdit ? <td className="px-3 py-2"><input type="checkbox" aria-label={`Select ${show(tracker.fields[0], r.data[tracker.fields[0].key], currency, links)}`} checked={selected.has(r.id)} onChange={(e) => tick([r.id], e.target.checked)} /></td> : null}
                    {tracker.fields.map((f, i) => (
                      <td key={f.key} className="max-w-72 px-3 py-2">
                        {i === 0 ? (
                          <span className="flex items-center gap-2">
                            <button type="button" className="min-w-24 truncate text-left font-medium hover:underline" onClick={() => onOpen(r)}>{show(f, r.data[f.key], currency, links)}</button>
                            {tone ? <span className={`chip ${tone === "good" ? "chip-good" : tone === "warn" ? "chip-warn" : "chip-critical"}`}>{toneLabels[tone]}</span> : null}
                          </span>
                        ) : (
                          <span className={cn("block truncate", f.type !== "long" && "whitespace-nowrap")}>{show(f, r.data[f.key], currency, links)}</span>
                        )}
                      </td>
                    ))}
                  </tr>
                );
              })}
              {!rows.length ? <EmptyRow columns={tracker.fields.length + 1}>No rows to show.</EmptyRow> : null}
            </tbody>
          </table>
        </div>
      </div>
      {pages > 1 ? (
        <nav aria-label="Pages of rows" className="flex flex-wrap items-center gap-2 text-sm">
          <button type="button" className="btn btn-sm" disabled={at === 0} onClick={() => setPage(at - 1)}>Previous</button>
          <span>Rows {(at * PAGE + 1).toLocaleString("en-GB")} to {(at * PAGE + shown.length).toLocaleString("en-GB")} of {sorted.length.toLocaleString("en-GB")}</span>
          <button type="button" className="btn btn-sm" disabled={at >= pages - 1} onClick={() => setPage(at + 1)}>Next</button>
        </nav>
      ) : null}
    </div>
  );
}
