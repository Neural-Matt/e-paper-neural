"use client";

import { useState } from "react";
import { Field, FormError, SubmitButton, useSubmit } from "@/components/account/AccountShell";
import { SelectField } from "@/components/admin/shared";
import { TextArea, useLoad } from "@/components/issues/shared";
import { measurable, TrackerData, TrackerSummary } from "@/components/trackers/shared";
import { FilterList, More, readyFilters } from "@/components/trackers/ui";
import { Drawer } from "@/components/ui/Drawer";
import type { Filter, Measure } from "@/lib/tracker";
import { api, WorkspacePayload } from "@/state/shared-sync";
import { departmentsOf, frequencies, frequencyLabels, KpiItem, myDepartment } from "./shared";
import { kpiTemplates } from "./templates";

const measures: Array<[Measure, string]> = [["count", "Number of rows"], ["sum", "Total"], ["average", "Average"], ["min", "Smallest"], ["max", "Largest"]];

function TrackerLink({ trackerId, measure, column, filters, onChange }: { trackerId: string; measure: Measure; column: string; filters: Filter[]; onChange: (patch: { trackerId?: string; measure?: Measure; column?: string; filters?: Filter[] }) => void }) {
  const { data: list, error } = useLoad<{ trackers: TrackerSummary[] }>("/api/v1/trackers");
  const { data: loaded, error: openError } = useLoad<TrackerData>(trackerId ? `/api/v1/trackers?id=${encodeURIComponent(trackerId)}` : null);
  const tracker = loaded?.tracker.id === trackerId ? loaded.tracker : null;
  return (
    <div className="space-y-3">
      <SelectField label="Follow a tracker" hint="The figure then updates from the tracker by itself." value={trackerId} onChange={(e) => onChange({ trackerId: e.target.value, column: "", filters: [] })}>
        <option value="">No, figures are entered by hand</option>
        {trackerId && !list?.trackers.some((t) => t.id === trackerId) ? <option value={trackerId}>A tracker you cannot open</option> : null}
        {list?.trackers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
      </SelectField>
      <FormError message={error ?? openError} />
      {trackerId ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <SelectField label="Measure" value={measure} onChange={(e) => onChange({ measure: e.target.value as Measure })}>{measures.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</SelectField>
            {measure !== "count" ? (
              <SelectField label="Of column" required value={column} onChange={(e) => onChange({ column: e.target.value })}>
                <option value="">Choose</option>
                {tracker ? measurable(tracker.fields).map((f) => <option key={f.key} value={f.key}>{f.label}</option>) : column ? <option value={column}>{column}</option> : null}
              </SelectField>
            ) : null}
          </div>
          {tracker ? <FilterList legend="Only count rows where" fields={tracker.fields} filters={filters} onChange={(f) => onChange({ filters: f })} /> : null}
        </>
      ) : null}
    </div>
  );
}

export function KpiForm({ kpi, shared, onClose, onSaved }: { kpi: KpiItem | null; shared: WorkspacePayload; onClose: () => void; onSaved: (id: string) => Promise<void> }) {
  const [v, setValues] = useState(() => ({
    name: kpi?.name ?? "", definition: kpi?.definition ?? "", formula: kpi?.formula ?? "", unit: kpi?.unit ?? "", source: kpi?.source ?? "",
    ownerId: kpi ? (kpi.owner_id ?? "") : shared.member.id, department: kpi ? (kpi.department ?? "") : myDepartment(shared), validatorId: kpi?.validator_id ?? "",
    frequency: kpi?.frequency ?? "monthly", direction: kpi?.direction ?? "higher", target: kpi ? String(kpi.target) : "", amber: kpi ? String(kpi.amber) : "", weight: String(kpi?.weight ?? 1),
    trackerId: kpi?.tracker_id ?? "", measure: (kpi?.tracker_measure?.measure ?? "count") as Measure, column: kpi?.tracker_measure?.field ?? "", filters: (kpi?.tracker_measure?.filters ?? []) as Filter[],
    active: true,
  }));
  const set = (patch: Partial<typeof v>) => setValues((now) => ({ ...now, ...patch }));
  const { busy, error, run } = useSubmit();
  const departments = [...new Set([...departmentsOf(shared), v.department].filter(Boolean))];

  const save = () =>
    run(async () => {
      if (!v.active && !window.confirm(`Retire "${v.name}"? It leaves the library and scorecards.`)) return;
      const { id } = await api<{ id: string }>("/api/v1/kpis", "POST", {
        id: kpi?.id, version: kpi?.version, name: v.name, definition: v.definition, formula: v.formula, unit: v.unit, source: v.source, ownerId: v.ownerId || null, department: v.department, validatorId: v.validatorId || null,
        frequency: v.frequency, direction: v.direction, target: Number(v.target), amber: Number(v.amber), weight: Number(v.weight), active: v.active,
        trackerId: v.trackerId || null,
        trackerMeasure: v.trackerId ? { measure: v.measure, ...(v.measure !== "count" ? { field: v.column } : {}), filters: readyFilters(v.filters) } : null,
      });
      await onSaved(id);
    });
  const members = shared.members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>);

  return (
    <Drawer open onClose={onClose} title={kpi ? "Edit KPI" : "New KPI"}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        {!kpi ? (
          <SelectField
            label="Start from a template (optional)" value=""
            onChange={(e) => {
              const [group, index] = e.target.value.split("|");
              const t = kpiTemplates[group]?.[Number(index)];
              if (t) set({ ...t, department: departments.find((d) => d.toLowerCase() === group.toLowerCase()) ?? v.department });
            }}
          >
            <option value="">Choose</option>
            {Object.entries(kpiTemplates).map(([group, list]) => <optgroup key={group} label={group}>{list.map((t, i) => <option key={t.name} value={`${group}|${i}`}>{t.name}</option>)}</optgroup>)}
          </SelectField>
        ) : null}
        <Field label="Name" required maxLength={150} value={v.name} onChange={(e) => set({ name: e.target.value })} />
        <div className="grid grid-cols-2 gap-3">
          <SelectField label="Better when" value={v.direction} onChange={(e) => set({ direction: e.target.value as "higher" | "lower" })}>
            <option value="higher">Higher</option>
            <option value="lower">Lower</option>
          </SelectField>
          <SelectField label="How often" value={v.frequency} onChange={(e) => set({ frequency: e.target.value })}>{frequencies.map((f) => <option key={f} value={f}>{frequencyLabels[f]}</option>)}</SelectField>
          <Field label="Target" type="number" step="any" required value={v.target} onChange={(e) => set({ target: e.target.value })} />
          <Field label="Amber limit" type="number" step="any" required hint={v.direction === "higher" ? "Below this is off target." : "Above this is off target."} value={v.amber} onChange={(e) => set({ amber: e.target.value })} />
        </div>
        <Field label="Unit" maxLength={20} hint="For example %, days or calls." value={v.unit} onChange={(e) => set({ unit: e.target.value })} />
        <SelectField label="Department" value={v.department} onChange={(e) => set({ department: e.target.value })}>
          <option value="">Company-wide</option>
          {departments.map((d) => <option key={d}>{d}</option>)}
        </SelectField>
        <SelectField label="Owner" value={v.ownerId} onChange={(e) => set({ ownerId: e.target.value })}>
          <option value="">No owner</option>
          {members}
        </SelectField>
        <More open={Boolean(kpi?.tracker_id)}>
          <TextArea label="Definition" maxLength={2000} value={v.definition} onChange={(e) => set({ definition: e.target.value })} />
          <TextArea label="Formula (in words)" rows={2} maxLength={1000} value={v.formula} onChange={(e) => set({ formula: e.target.value })} />
          <Field label="Source" maxLength={300} value={v.source} onChange={(e) => set({ source: e.target.value })} />
          <SelectField label="Validator" hint="Someone other than the owner, who confirms figures." value={v.validatorId} onChange={(e) => set({ validatorId: e.target.value })}>
            <option value="">No validator</option>
            {members}
          </SelectField>
          <Field label="Weight" type="number" min={0.01} max={1000} step="any" required value={v.weight} onChange={(e) => set({ weight: e.target.value })} />
          <TrackerLink trackerId={v.trackerId} measure={v.measure} column={v.column} filters={v.filters} onChange={set} />
          {kpi ? <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!v.active} onChange={(e) => set({ active: !e.target.checked })} /> Retire this KPI</label> : null}
        </More>
        <FormError message={error} />
        <SubmitButton busy={busy} className="btn btn-primary">{kpi ? "Save" : "Create KPI"}</SubmitButton>
      </form>
    </Drawer>
  );
}
