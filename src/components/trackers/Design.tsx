"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, Trash2 } from "lucide-react";
import { Field, FormError, SubmitButton, useSubmit } from "@/components/account/AccountShell";
import { SelectField } from "@/components/admin/shared";
import { TextArea, useLoad } from "@/components/issues/shared";
import { functionNames } from "@/lib/formula";
import { calculate, checkFields, fieldTypes, TrackerField, Widget } from "@/lib/tracker";
import type { Level } from "@/server/trackers";
import { api, RequestError, WorkspacePayload } from "@/state/shared-sync";
import { typeLabels } from "./ImportPanel";
import { Audience, choiceFields, definitionOf, isBlank, levelLabels, measurable, newKey, Rule, show, titleOf, toneLabels, TrackerData, TrackerDef, TrackerSummary } from "./shared";
import { FilterList, FilterValue, More, plural, readyFilters, RowProblems, todayIn } from "./ui";

const measures: Array<[Widget["measure"], string]> = [["count", "Number of rows"], ["sum", "Total"], ["average", "Average"], ["min", "Smallest"], ["max", "Largest"]];
const chartTypes: Array<[Widget["type"], string]> = [["number", "Single figure"], ["bar", "Bar chart"], ["line", "Line chart"], ["pie", "Pie chart"]];
const conditions: Array<[Rule["op"], string]> = [["is", "is"], ["is_not", "is not"], ["above", "is above or after"], ["below", "is below or before"], ["blank", "is blank"], ["not_blank", "is not blank"]];

/** Drops charts, rules and the key that point at columns that have gone or no longer suit them. */
function tidy(def: TrackerDef): TrackerDef {
  const keys = new Set(def.fields.map((f) => f.key));
  const ok = (k?: string) => !k || keys.has(k);
  return {
    ...def,
    keyField: def.fields.some((f) => f.key === def.keyField && f.type !== "formula") ? def.keyField : null,
    widgets: def.widgets.filter((w) => ok(w.field) && ok(w.groupBy)).map((w) => ({ ...w, filters: readyFilters(w.filters ?? []).filter((f) => keys.has(f.field)) })),
    rules: def.rules.filter((r) => keys.has(r.field)),
  };
}

function ColumnEditor({ field, index, count, others, trackers, hasData, onChange, onMove, onRemove, onRenamed, values }: {
  field: TrackerField; index: number; count: number; others: TrackerField[]; trackers: TrackerSummary[]; hasData: boolean; values: () => string[];
  onChange: (patch: Partial<TrackerField>) => void; onMove: (by: number) => void; onRemove: () => void; onRenamed: (from: string) => void;
}) {
  const [before, setBefore] = useState(field.label);
  const [options, setOptions] = useState((field.options ?? []).join("\n"));
  const setType = (type: TrackerField["type"]) => {
    // A choice column made from existing data starts with the values already there.
    const next = type === "choice" && !field.options?.length ? [...new Set(values())].slice(0, 200) : field.options;
    setOptions((next ?? []).join("\n"));
    onChange({ type, options: type === "choice" ? next : undefined, formula: type === "formula" ? (field.formula ?? "") : undefined, linkTo: type === "link" ? field.linkTo : undefined });
  };
  return (
    <li className="space-y-2 rounded-xl border border-[var(--line)] p-3">
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-0 flex-1 basis-44">
          <Field label={`Column ${index + 1} name`} required maxLength={100} value={field.label} onFocus={() => setBefore(field.label)} onBlur={() => onRenamed(before)} onChange={(e) => onChange({ label: e.target.value })} />
        </div>
        <div className="basis-40">
          <SelectField label="Type" value={field.type} onChange={(e) => setType(e.target.value as TrackerField["type"])}>
            {fieldTypes.map((t) => <option key={t} value={t}>{typeLabels[t]}</option>)}
          </SelectField>
        </div>
        <button type="button" className="btn p-2" aria-label={`Move ${field.label} up`} disabled={index === 0} onClick={() => onMove(-1)}><ArrowUp className="h-4 w-4" /></button>
        <button type="button" className="btn p-2" aria-label={`Move ${field.label} down`} disabled={index === count - 1} onClick={() => onMove(1)}><ArrowDown className="h-4 w-4" /></button>
        <button
          type="button" className="btn p-2" aria-label={`Remove ${field.label}`} disabled={count === 1}
          onClick={() => { if (!hasData || window.confirm(`Remove "${field.label}"? Its values will no longer be shown, and charts or rules using it are removed.`)) onRemove(); }}
        ><Trash2 className="h-4 w-4" /></button>
      </div>
      {field.type === "choice" ? <TextArea label="Choices, one per line" required value={options} onChange={(e) => { setOptions(e.target.value); onChange({ options: [...new Set(e.target.value.split("\n").map((s) => s.trim()).filter(Boolean))] }); }} /> : null}
      {field.type === "formula" ? <TextArea label="Formula" hint={`For example [Invoiced] - [Paid]. Columns: ${others.map((f) => `[${f.label}]`).join(" ")}. Functions: ${functionNames.join(", ")}.`} maxLength={1000} value={field.formula ?? ""} onChange={(e) => onChange({ formula: e.target.value })} /> : null}
      {field.type === "link" ? (
        <SelectField label="Links to" value={field.linkTo ?? ""} onChange={(e) => onChange({ linkTo: e.target.value || undefined })}>
          <option value="">Choose a tracker</option>
          {trackers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </SelectField>
      ) : null}
      {field.type !== "formula" ? (
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={field.required ?? false} onChange={(e) => onChange({ required: e.target.checked })} /> Required</label>
      ) : null}
    </li>
  );
}

function ChartsEditor({ def, onChange }: { def: TrackerDef; onChange: (widgets: Widget[]) => void }) {
  const set = (id: string, patch: Partial<Widget>) => onChange(def.widgets.map((w) => (w.id === id ? { ...w, ...patch } : w)));
  const numeric = measurable(def.fields);
  return (
    <div className="space-y-2">
      {def.widgets.map((w) => (
        <fieldset key={w.id} className="min-w-0 space-y-2 rounded-xl border border-[var(--line)] p-3">
          <legend className="px-1 text-xs font-medium">{w.title || "Chart"}</legend>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            <Field label="Title" required maxLength={100} value={w.title} onChange={(e) => set(w.id, { title: e.target.value })} />
            <SelectField label="Show as" value={w.type} onChange={(e) => set(w.id, { type: e.target.value as Widget["type"] })}>{chartTypes.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</SelectField>
            <SelectField label="Measure" value={w.measure} onChange={(e) => set(w.id, { measure: e.target.value as Widget["measure"], field: e.target.value === "count" ? undefined : (w.field ?? numeric[0]?.key) })}>
              {measures.filter(([v]) => v === "count" || numeric.length).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </SelectField>
            {w.measure !== "count" ? <SelectField label="Of column" value={w.field ?? ""} onChange={(e) => set(w.id, { field: e.target.value })}>{numeric.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}</SelectField> : null}
            {w.type !== "number" ? (
              <SelectField label="Grouped by" hint="Dates are grouped by month." value={w.groupBy ?? ""} onChange={(e) => set(w.id, { groupBy: e.target.value || undefined })}>
                <option value="">Nothing</option>
                {def.fields.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
              </SelectField>
            ) : null}
          </div>
          <FilterList legend="Only count rows where" fields={def.fields} filters={w.filters ?? []} onChange={(filters) => set(w.id, { filters })} />
          <button type="button" className="btn btn-sm" onClick={() => onChange(def.widgets.filter((x) => x.id !== w.id))}>Remove chart</button>
        </fieldset>
      ))}
      <button type="button" className="btn btn-sm" disabled={def.widgets.length >= 30} onClick={() => onChange([...def.widgets, { id: `w${Date.now().toString(36)}`, title: "Rows", type: choiceFields(def.fields).length ? "bar" : "number", measure: "count", groupBy: choiceFields(def.fields)[0]?.key }])}>Add chart</button>
    </div>
  );
}

function RulesEditor({ def, onChange }: { def: TrackerDef; onChange: (rules: Rule[]) => void }) {
  const set = (i: number, patch: Partial<Rule>) => onChange(def.rules.map((r, n) => (n === i ? { ...r, ...patch } : r)));
  return (
    <div className="space-y-2">
      {def.rules.map((r, i) => (
        <div key={i} className="flex flex-wrap items-end gap-2">
          <SelectField label="When" value={r.field} onChange={(e) => set(i, { field: e.target.value, value: "" })}>{def.fields.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}</SelectField>
          <SelectField label="Condition" value={r.op} onChange={(e) => set(i, { op: e.target.value as Rule["op"] })}>{conditions.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</SelectField>
          {r.op !== "blank" && r.op !== "not_blank" ? <FilterValue label="Value" field={def.fields.find((f) => f.key === r.field)} value={r.value ?? ""} onChange={(value) => set(i, { value })} /> : null}
          <SelectField label="Mark as" value={r.colour} onChange={(e) => set(i, { colour: e.target.value as Rule["colour"] })}>
            <option value="critical">{toneLabels.critical} (red)</option>
            <option value="warn">{toneLabels.warn} (amber)</option>
            <option value="good">{toneLabels.good} (green)</option>
          </SelectField>
          <button type="button" className="btn btn-sm" onClick={() => onChange(def.rules.filter((_, n) => n !== i))}>Remove</button>
        </div>
      ))}
      <button type="button" className="btn btn-sm" disabled={def.rules.length >= 30} onClick={() => onChange([...def.rules, { field: def.fields[0].key, op: "is", value: "", colour: "warn" }])}>Add colour rule</button>
    </div>
  );
}

export function Design({ data, shared, reload, onClose }: { data: TrackerData; shared: WorkspacePayload; reload: () => Promise<void>; onClose: () => void }) {
  const { tracker, rows, links } = data;
  const [def, setDef] = useState<TrackerDef>(() => definitionOf(tracker));
  const [problems, setProblems] = useState<Array<{ row: number; errors: string[] }>>([]);
  const { data: list } = useLoad<{ trackers: TrackerSummary[] }>("/api/v1/trackers");
  const { busy, error, run } = useSubmit();
  const set = (patch: Partial<TrackerDef>) => setDef((d) => ({ ...d, ...patch }));
  const currency = shared.tenant.currency;

  const problem = checkFields(def.fields.map((f) => (f.type === "link" && !f.linkTo ? { ...f, type: "text" } : f)));
  const formulas = def.fields.filter((f) => f.type === "formula");
  const preview = !problem && formulas.length ? calculate(def.fields, rows.slice(0, 3).map((r) => r.data), todayIn(shared.tenant.timezone)) : [];

  const setColumn = (key: string, patch: Partial<TrackerField>) => setDef((d) => ({ ...d, fields: d.fields.map((f) => (f.key === key ? { ...f, ...patch } : f)) }));
  const move = (i: number, by: number) => setDef((d) => {
    const fields = [...d.fields];
    [fields[i], fields[i + by]] = [fields[i + by], fields[i]];
    return { ...d, fields };
  });
  /** Keeps formulas working when a column they use is renamed. */
  const renamed = (key: string, from: string) => setDef((d) => {
    const to = d.fields.find((f) => f.key === key)?.label.trim();
    const old = from.trim();
    if (!to || !old || to === old) return d;
    const pattern = new RegExp(`\\[\\s*${old.replace(/[.*+?^${}()|\\]/g, "\\$&")}\\s*\\]`, "gi");
    return { ...d, fields: d.fields.map((f) => (f.formula ? { ...f, formula: f.formula.replace(pattern, () => `[${to}]`) } : f)) };
  });

  const save = () =>
    run(async () => {
      setProblems([]);
      try {
        await api("/api/v1/trackers", "PATCH", { id: tracker.id, version: tracker.version, tracker: tidy(def) });
      } catch (caught) {
        if (caught instanceof RequestError) setProblems(caught.problems ?? []);
        throw caught;
      }
      await reload();
      onClose();
    });
  const archive = () =>
    run(async () => {
      if (!tracker.archived && !window.confirm(`Archive "${tracker.name}"? Nobody can add or change rows until it is brought back.`)) return;
      await api("/api/v1/trackers", "PATCH", { id: tracker.id, archived: !tracker.archived });
      await reload();
      onClose();
    });
  const members = shared.members.filter((m) => m.id !== shared.member.id);

  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <section className="card card-pad space-y-3">
        <h3 className="text-sm font-semibold">Columns</h3>
        <ol className="space-y-2">
          {def.fields.map((f, i) => (
            <ColumnEditor
              key={f.key} field={f} index={i} count={def.fields.length} trackers={list?.trackers ?? []}
              others={def.fields.filter((x) => x.key !== f.key)}
              hasData={rows.some((r) => !isBlank(r.data[f.key])) && f.type !== "formula"}
              values={() => rows.map((r) => String(r.data[f.key] ?? "").trim()).filter((v) => v && v.length <= 100)}
              onChange={(patch) => setColumn(f.key, patch)} onMove={(by) => move(i, by)} onRenamed={(from) => renamed(f.key, from)}
              onRemove={() => setDef((d) => tidy({ ...d, fields: d.fields.filter((x) => x.key !== f.key) }))}
            />
          ))}
        </ol>
        <button type="button" className="btn" disabled={def.fields.length >= 100} onClick={() => set({ fields: [...def.fields, { key: newKey("column", def.fields.map((f) => f.key)), label: `Column ${def.fields.length + 1}`, type: "text" }] })}>Add column</button>
        <FormError message={problem} />
        {preview.length ? (
          <div className="overflow-x-auto rounded-xl bg-[var(--surface-2)] p-2 text-xs">
            <table className="min-w-full text-left">
              <caption className="pb-1 text-left font-medium">Formula results on your first rows</caption>
              <thead><tr><th scope="col" className="pr-3">Row</th>{formulas.map((f) => <th key={f.key} scope="col" className="pr-3">{f.label}</th>)}</tr></thead>
              <tbody>{preview.map((p, i) => <tr key={rows[i].id}><td className="pr-3">{titleOf(tracker.fields, rows[i].data, currency, links)}</td>{formulas.map((f) => <td key={f.key} className="pr-3">{show(f, p[f.key], currency)}</td>)}</tr>)}</tbody>
            </table>
          </div>
        ) : null}
      </section>

      <section className="card card-pad space-y-3">
        <h3 className="text-sm font-semibold">Who can see and change it</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <SelectField label="Audience" value={def.audience} onChange={(e) => set({ audience: e.target.value as Audience })}>
            <option value="private">Only me and the people named below</option>
            <option value="unit">A department</option>
            <option value="everyone">Everyone in the organisation</option>
          </SelectField>
          {def.audience === "unit" ? (
            <SelectField label="Department" required value={def.unitId ?? ""} onChange={(e) => set({ unitId: e.target.value || null })}>
              <option value="">Choose</option>
              {shared.units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </SelectField>
          ) : null}
        </div>
        {def.audience !== "private" ? <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={def.audienceEdits} onChange={(e) => set({ audienceEdits: e.target.checked })} /> They can also change rows</label> : null}
        {def.people.map((p) => (
          <div key={p.id} className="flex flex-wrap items-center gap-2 text-sm">
            <span className="min-w-0 flex-1">{shared.members.find((m) => m.id === p.id)?.name ?? "Former member"}</span>
            <select className="input !w-36" aria-label="Access level" value={p.level} onChange={(e) => set({ people: def.people.map((x) => (x.id === p.id ? { ...x, level: e.target.value as Level } : x)) })}>
              {(Object.keys(levelLabels) as Level[]).map((l) => <option key={l} value={l}>{levelLabels[l]}</option>)}
            </select>
            <button type="button" className="btn btn-sm" onClick={() => set({ people: def.people.filter((x) => x.id !== p.id) })}>Remove</button>
          </div>
        ))}
        <SelectField label="Add a person" value="" onChange={(e) => e.target.value && set({ people: [...def.people, { id: e.target.value, level: "view" }] })}>
          <option value="">Choose</option>
          {members.filter((m) => !def.people.some((p) => p.id === m.id)).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </SelectField>
      </section>

      <More label={`Name, key column, charts and colour rules (${plural(def.widgets.length, "chart")}, ${plural(def.rules.length, "rule")})`}>
        <Field label="Tracker name" required maxLength={120} value={def.name} onChange={(e) => set({ name: e.target.value })} />
        <TextArea label="Description" rows={2} maxLength={1000} value={def.description} onChange={(e) => set({ description: e.target.value })} />
        <SelectField label="Key column" hint="Imports update the row with the same value in this column." value={def.keyField ?? ""} onChange={(e) => set({ keyField: e.target.value || null })}>
          <option value="">None</option>
          {def.fields.filter((f) => f.type !== "formula").map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
        </SelectField>
        <h4 className="text-sm font-semibold">Charts</h4>
        <ChartsEditor def={def} onChange={(widgets) => set({ widgets })} />
        <h4 className="text-sm font-semibold">Colour rules</h4>
        <RulesEditor def={def} onChange={(rules) => set({ rules })} />
      </More>

      <RowProblems problems={problems} label={(n) => `Row "${rows[n - 1] ? titleOf(tracker.fields, rows[n - 1].data, currency, links) : n}"`} />
      <FormError message={error} />
      <div className="flex flex-wrap gap-2">
        <SubmitButton busy={busy} className="btn btn-primary">Save design</SubmitButton>
        <button type="button" className="btn" disabled={busy} onClick={onClose}>Cancel</button>
        <button type="button" className="btn btn-ghost ml-auto" disabled={busy} onClick={() => void archive()}>{tracker.archived ? "Bring back" : "Archive tracker"}</button>
      </div>
    </form>
  );
}
