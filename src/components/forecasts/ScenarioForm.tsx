"use client";

import { useState } from "react";
import { Field, FormError, SubmitButton, useSubmit } from "@/components/account/AccountShell";
import { SelectField } from "@/components/admin/shared";
import { Drawer } from "@/components/ui/Drawer";
import { api, RequestError } from "@/state/shared-sync";
import type { Scenario } from "./shared";

interface Line { id: string; name: string; type: "income" | "cost"; monthly: string; growth: string; best: string; worst: string }
const newLine = (type: Line["type"] = "income"): Line => ({ id: `l${Math.random().toString(36).slice(2, 10)}`, name: "", type, monthly: "", growth: "0", best: "0", worst: "0" });

export function ScenarioForm({ scenario, currency, onClose, onReload, onSaved }: { scenario: Scenario | null; currency: string; onClose: () => void; onReload: () => Promise<void>; onSaved: (id: string) => Promise<void> }) {
  const [v, setValues] = useState(() => ({
    name: scenario?.name ?? "", shared: scenario?.shared ?? false, currency: scenario?.model.currency ?? currency,
    months: String(scenario?.model.months ?? 12), cash: scenario ? String(scenario.model.cash) : "",
    lines: scenario ? scenario.model.lines.map((l): Line => ({ ...l, monthly: String(l.monthly), growth: String(l.growth), best: String(l.best), worst: String(l.worst) })) : [newLine()],
  }));
  const set = (patch: Partial<typeof v>) => setValues((now) => ({ ...now, ...patch }));
  const setLine = (id: string, patch: Partial<Line>) => setValues((now) => ({ ...now, lines: now.lines.map((l) => (l.id === id ? { ...l, ...patch } : l)) }));
  const { busy, error, run } = useSubmit();
  const [conflict, setConflict] = useState(false);
  const save = () =>
    run(async () => {
      try {
        const { id } = await api<{ id: string }>("/api/v1/scenarios", "POST", {
          id: scenario?.id, version: scenario?.version, name: v.name, shared: v.shared,
          model: { currency: v.currency.toUpperCase(), months: Number(v.months), cash: Number(v.cash), lines: v.lines.map((l) => ({ ...l, monthly: Number(l.monthly), growth: Number(l.growth), best: Number(l.best), worst: Number(l.worst) })) },
        });
        await onSaved(id);
      } catch (caught) {
        setConflict(caught instanceof RequestError && caught.status === 409);
        throw caught;
      }
    });
  return (
    <Drawer open onClose={onClose} title={scenario ? "Edit scenario" : "New scenario"} subtitle="These are your assumptions. Titan does not check them against your records.">
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <Field label="Name" required maxLength={120} value={v.name} onChange={(e) => set({ name: e.target.value })} />
        <div className="grid grid-cols-2 gap-3">
          <Field label="Currency" required pattern="[A-Za-z]{3}" maxLength={3} hint="Three letters, such as GBP." value={v.currency} onChange={(e) => set({ currency: e.target.value })} />
          <Field label="Months ahead" type="number" required min={1} max={60} value={v.months} onChange={(e) => set({ months: e.target.value })} />
        </div>
        <Field label="Cash at the start" type="number" step="any" required value={v.cash} onChange={(e) => set({ cash: e.target.value })} />
        {v.lines.map((l, i) => (
          <fieldset key={l.id} className="min-w-0 space-y-3 rounded-xl border border-[var(--line)] p-3">
            <legend className="px-1 text-sm font-medium">Line {i + 1}</legend>
            <Field label="Line name" required maxLength={100} value={l.name} onChange={(e) => setLine(l.id, { name: e.target.value })} />
            <div className="grid grid-cols-2 gap-3">
              <SelectField label="Type" value={l.type} onChange={(e) => setLine(l.id, { type: e.target.value as Line["type"] })}>
                <option value="income">Income</option>
                <option value="cost">Cost</option>
              </SelectField>
              <Field label="Amount each month" type="number" step="any" min={0} required value={l.monthly} onChange={(e) => setLine(l.id, { monthly: e.target.value })} />
              <Field label="Growth a month (%)" type="number" step="any" min={-50} max={50} required value={l.growth} onChange={(e) => setLine(l.id, { growth: e.target.value })} />
              <Field label="Best case change (%)" type="number" step="any" min={-100} max={500} required value={l.best} onChange={(e) => setLine(l.id, { best: e.target.value })} />
              <Field label="Worst case change (%)" type="number" step="any" min={-100} max={500} required value={l.worst} onChange={(e) => setLine(l.id, { worst: e.target.value })} />
            </div>
            <p className="text-xs text-[var(--ink-3)]">{l.type === "cost" ? "For a cost, a minus figure is usually the best case." : "For income, a minus figure is usually the worst case."}</p>
            {v.lines.length > 1 ? <button type="button" className="btn btn-sm" onClick={() => set({ lines: v.lines.filter((x) => x.id !== l.id) })}>Remove line {i + 1}</button> : null}
          </fieldset>
        ))}
        {v.lines.length < 100 ? <button type="button" className="btn btn-sm" onClick={() => set({ lines: [...v.lines, newLine("cost")] })}>Add line</button> : null}
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1" checked={v.shared} onChange={(e) => set({ shared: e.target.checked })} />
          Share with people who can see all finance records
        </label>
        <FormError message={error} />
        {conflict ? <button type="button" className="btn" onClick={() => void onReload()}>Reload scenarios</button> : null}
        <SubmitButton busy={busy} className="btn btn-primary">{scenario ? "Save scenario" : "Create scenario"}</SubmitButton>
      </form>
    </Drawer>
  );
}
