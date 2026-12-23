"use client";

import { ReactNode } from "react";
import { X } from "lucide-react";
import { SelectField } from "@/components/admin/shared";
import { Field } from "@/components/account/AccountShell";
import type { Filter, TrackerField } from "@/lib/tracker";

export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;
export const num = (n: number) => n.toLocaleString("en-GB", { maximumFractionDigits: 2 });
export function money(n: number, currency: string) {
  try {
    return new Intl.NumberFormat("en-GB", { style: "currency", currency, maximumFractionDigits: 2 }).format(n);
  } catch {
    return `${currency} ${num(n)}`;
  }
}
/** Today in the organisation's time zone, as YYYY-MM-DD. */
export const todayIn = (timeZone: string) => new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

export function More({ label = "More options", children, open }: { label?: string; children: ReactNode; open?: boolean }) {
  return (
    <details className="rounded-xl border border-[var(--line)] px-3 py-2" open={open}>
      <summary className="cursor-pointer text-sm font-medium">{label}</summary>
      <div className="space-y-3 pt-3">{children}</div>
    </details>
  );
}

export function Notice({ children }: { children: ReactNode }) {
  return <p role="status" className="rounded-lg bg-[var(--warn-soft)] px-3 py-2 text-sm text-[var(--warn-ink)]">{children}</p>;
}

/** Server row problems, named by the row numbers the person can see. */
export function RowProblems({ problems, label }: { problems: Array<{ row: number; errors: string[] }>; label: (row: number) => string }) {
  if (!problems.length) return null;
  return (
    <div role="alert" className="max-h-56 overflow-y-auto rounded-lg bg-[var(--critical-soft)] px-3 py-2 text-sm text-[var(--critical-ink)]">
      <ul className="space-y-1">
        {problems.map((p) => <li key={p.row}><strong>{label(p.row)}:</strong> {p.errors.join(" ")}</li>)}
      </ul>
    </div>
  );
}

const ops: Array<[Filter["op"], string]> = [["is", "is"], ["is_not", "is not"], ["above", "is above or after"], ["below", "is below or before"], ["blank", "is blank"], ["not_blank", "is not blank"]];

export function FilterValue({ field, label, value, onChange }: { field?: TrackerField; label: string; value: string; onChange: (v: string) => void }) {
  if (field?.type === "choice" || field?.type === "yesno")
    return (
      <SelectField label={label} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Choose</option>
        {field.type === "yesno" ? <><option value="true">Yes</option><option value="false">No</option></> : field.options?.map((o) => <option key={o}>{o}</option>)}
      </SelectField>
    );
  return <Field label={label} type={field?.type === "date" ? "date" : "text"} maxLength={200} value={value} onChange={(e) => onChange(e.target.value)} />;
}

export function FilterList({ fields, filters, onChange, legend = "Filters" }: { fields: TrackerField[]; filters: Filter[]; onChange: (next: Filter[]) => void; legend?: string }) {
  const set = (i: number, patch: Partial<Filter>) => onChange(filters.map((f, at) => (at === i ? { ...f, ...patch } : f)));
  return (
    <fieldset className="min-w-0 space-y-2">
      <legend className="sr-only">{legend}</legend>
      {filters.map((f, i) => (
        <div key={i} className="flex flex-wrap items-end gap-2">
          <SelectField label="Column" value={f.field} onChange={(e) => set(i, { field: e.target.value, value: "" })}>
            {fields.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
          </SelectField>
          <SelectField label="Condition" value={f.op} onChange={(e) => set(i, { op: e.target.value as Filter["op"] })}>
            {ops.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </SelectField>
          {f.op !== "blank" && f.op !== "not_blank" ? <FilterValue field={fields.find((x) => x.key === f.field)} label="Value" value={f.value ?? ""} onChange={(value) => set(i, { value })} /> : null}
          <button type="button" className="btn btn-ghost p-2" aria-label="Remove filter" onClick={() => onChange(filters.filter((_, at) => at !== i))}><X className="h-4 w-4" /></button>
        </div>
      ))}
      {fields.length && filters.length < 10 ? <button type="button" className="btn btn-sm" onClick={() => onChange([...filters, { field: fields[0].key, op: "is", value: "" }])}>Add filter</button> : null}
    </fieldset>
  );
}

/** A filter whose value has not been chosen yet does nothing. */
export const readyFilters = (filters: Filter[]) => filters.filter((f) => f.op === "blank" || f.op === "not_blank" || (f.value ?? "") !== "");
