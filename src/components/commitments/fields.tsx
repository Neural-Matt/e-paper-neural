"use client";

import { TextareaHTMLAttributes, useId, useState } from "react";
import { Field } from "@/components/account/AccountShell";
import { SelectField } from "@/components/admin/shared";
import type { ChecklistItem, Commitment } from "./shared";

export function TextArea({ label, hint, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string; hint?: string }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-xs font-medium text-[var(--ink-2)]">{label}</label>
      <textarea rows={2} {...props} id={id} aria-describedby={hint ? `${id}-hint` : undefined} className="input" />
      {hint ? <p id={`${id}-hint`} className="mt-1 text-xs text-[var(--ink-3)]">{hint}</p> : null}
    </div>
  );
}

export function CheckList({ legend, hint, options, value, onChange }: { legend: string; hint?: string; options: Array<{ id: string; label: string }>; value: string[]; onChange: (next: string[]) => void }) {
  const [filter, setFilter] = useState("");
  const shown = options.filter((o) => o.label.toLowerCase().includes(filter.toLowerCase()));
  return (
    <fieldset className="min-w-0">
      <legend className="mb-1 text-xs font-medium text-[var(--ink-2)]">{legend}{value.length ? ` (${value.length} chosen)` : ""}</legend>
      {options.length > 8 ? <input className="input mb-1" aria-label={`Search ${legend.toLowerCase()}`} placeholder="Search" value={filter} onChange={(e) => setFilter(e.target.value)} /> : null}
      <div className="max-h-40 overflow-y-auto rounded-xl border border-[var(--line)] p-1">
        {shown.map((o) => (
          <label key={o.id} className="flex items-start gap-2 rounded-lg px-2 py-1 text-sm row-hover">
            <input type="checkbox" className="mt-1" checked={value.includes(o.id)} onChange={(e) => onChange(e.target.checked ? [...value, o.id] : value.filter((v) => v !== o.id))} />
            <span className="min-w-0 break-words">{o.label}</span>
          </label>
        ))}
        {!shown.length ? <p className="px-2 py-1 text-xs text-[var(--ink-3)]">Nothing to choose.</p> : null}
      </div>
      {hint ? <p className="mt-1 text-xs text-[var(--ink-3)]">{hint}</p> : null}
    </fieldset>
  );
}

/** The optional parts of a commitment, as typed into a form. */
export interface Details {
  description: string; outcome: string; criteria: string; priority: string; dueTime: string; estimate: string; actual: string;
  evidenceRequired: boolean; approverId: string; escalateTo: string; contributors: string[]; dependsOn: string[]; recurrence: string; checklist: string;
}

export const detailsOf = (c?: Commitment): Details => ({
  description: c?.data.description ?? "", outcome: c?.data.outcome ?? "", criteria: c?.data.criteria ?? "", priority: c?.data.priority ?? "Medium", dueTime: c?.data.dueTime ?? "",
  estimate: c?.data.estimate?.toString() ?? "", actual: c?.data.actual?.toString() ?? "", evidenceRequired: c?.evidenceRequired ?? false, approverId: c?.approverId ?? "",
  escalateTo: c?.escalateTo ?? "", contributors: c?.contributors ?? [], dependsOn: c?.dependsOn ?? [], recurrence: c?.recurrence ?? "",
  checklist: (c?.data.checklist ?? []).map((i) => i.text).join("\n"),
});

/** Only what differs from `before`, in the API's shape, so untouched fields are never overwritten. */
export function changedDetails(now: Details, before: Details, checklist: ChecklistItem[] = []) {
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(now) as Array<keyof Details>) {
    const value = now[key];
    if (JSON.stringify(value) === JSON.stringify(before[key])) continue;
    if (key === "estimate" || key === "actual") out[key] = value === "" ? null : Number(value);
    else if (key === "approverId" || key === "escalateTo" || key === "recurrence") out[key] = value || null;
    else if (key === "checklist") {
      const left = [...checklist];
      out[key] = String(value).split("\n").map((t) => t.trim()).filter(Boolean).map((text, i) => {
        const at = left.findIndex((item) => item.text === text);
        return at >= 0 ? left.splice(at, 1)[0] : { id: `c${Date.now().toString(36)}-${i}`, text, done: false };
      });
    } else out[key] = value;
  }
  return out;
}

export function DetailFields({ value, onChange, agreed, actualEffort, people, work, ownerIds }: {
  value: Details; onChange: (next: Details) => void;
  /** Whether this person may change what was agreed, not just how the work is going. */
  agreed: boolean; actualEffort?: boolean;
  people: Array<{ id: string; label: string }>; work: Array<{ id: string; label: string }>; ownerIds: string[];
}) {
  const set = <K extends keyof Details>(key: K) => (next: Details[K]) => onChange({ ...value, [key]: next });
  const approvers = people.filter((p) => !ownerIds.includes(p.id) || p.id === value.approverId);
  return (
    <>
      <TextArea label="Description" maxLength={10000} value={value.description} onChange={(e) => set("description")(e.target.value)} />
      {agreed ? (
        <>
          <TextArea label="Expected outcome" maxLength={4000} value={value.outcome} onChange={(e) => set("outcome")(e.target.value)} />
          <TextArea label="Acceptance criteria" maxLength={4000} value={value.criteria} onChange={(e) => set("criteria")(e.target.value)} />
          <div className="grid grid-cols-2 gap-3">
            <SelectField label="Priority" value={value.priority} onChange={(e) => set("priority")(e.target.value)}>
              {["Low", "Medium", "High", "Critical"].map((p) => <option key={p}>{p}</option>)}
            </SelectField>
            <Field label="Due time" type="time" value={value.dueTime} onChange={(e) => set("dueTime")(e.target.value)} />
          </div>
        </>
      ) : null}
      <div className="grid grid-cols-2 gap-3">
        <Field label="Estimate (hours)" type="number" min={0} max={100000} step="any" value={value.estimate} onChange={(e) => set("estimate")(e.target.value)} />
        {actualEffort ? <Field label="Actual (hours)" type="number" min={0} max={100000} step="any" value={value.actual} onChange={(e) => set("actual")(e.target.value)} /> : null}
      </div>
      <TextArea label="Checklist" hint="One item per line." rows={3} value={value.checklist} onChange={(e) => set("checklist")(e.target.value)} />
      {agreed ? (
        <>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={value.evidenceRequired} onChange={(e) => set("evidenceRequired")(e.target.checked)} />
            Supporting evidence is required
          </label>
          <SelectField label="Approver" value={value.approverId} onChange={(e) => set("approverId")(e.target.value)}>
            <option value="">No approver</option>
            {approvers.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </SelectField>
          <SelectField label="Escalation contact" value={value.escalateTo} onChange={(e) => set("escalateTo")(e.target.value)}>
            <option value="">No extra contact</option>
            {people.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </SelectField>
          <CheckList legend="Contributors" options={people} value={value.contributors} onChange={set("contributors")} />
          <CheckList legend="Depends on" hint="This cannot be closed until these are finished." options={work} value={value.dependsOn} onChange={set("dependsOn")} />
          <SelectField label="Repeat" value={value.recurrence} onChange={(e) => set("recurrence")(e.target.value)}>
            <option value="">Does not repeat</option>
            <option value="daily">Daily</option>
            <option value="weekly">Weekly</option>
            <option value="monthly">Monthly</option>
            <option value="quarterly">Quarterly</option>
          </SelectField>
        </>
      ) : null}
    </>
  );
}
