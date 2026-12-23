"use client";

import { FormEvent, useState } from "react";
import { Field, FormError, SubmitButton, useSubmit } from "@/components/account/AccountShell";
import { SelectField } from "@/components/admin/shared";
import { CheckList } from "@/components/commitments/fields";
import type { Commitment } from "@/components/commitments/shared";
import { TextArea, useLoad } from "@/components/issues/shared";
import type { KpiItem } from "@/components/kpis/shared";
import { More } from "@/components/trackers/ui";
import { Drawer } from "@/components/ui/Drawer";
import { useToast } from "@/components/ui/Toast";
import { scopeFor } from "@/server/permissions";
import { useDemoStore } from "@/state/demo-store";
import { api, WorkspacePayload } from "@/state/shared-sync";
import { Item, Kind, kindLabels, perspectiveLabels, statusLabels } from "./model";

const num = (v: string) => (v.trim() === "" ? null : Number(v));
const text = (v: number | string | null | undefined) => (v === null || v === undefined ? "" : String(v));

export function StrategyForm({ item, parentId, items, shared, onClose, onSaved }: {
  item: Item | null; parentId?: string | null; items: Item[]; shared: WorkspacePayload; onClose: () => void; onSaved: (id: string) => Promise<void>;
}) {
  const { data } = useDemoStore();
  const kpis = useLoad<{ kpis: KpiItem[] }>("/api/v1/kpis");
  const commitments = useLoad<{ commitments: Commitment[] }>("/api/v1/commitments");
  const scope = scopeFor(shared.member.permissions, "kpis", "write");
  const myDepartment = shared.members.find((m) => m.id === shared.member.id)?.department ?? "";
  const f = item?.facts ?? {};
  const [form, setForm] = useState(() => ({
    title: item?.title ?? "", kind: (item?.kind ?? (parentId ? "initiative" : "objective")) as Kind, parentId: item ? (item.parent_id ?? "") : (parentId ?? ""),
    ownerId: item ? (item.owner_id ?? "") : shared.member.id, status: item?.status ?? "planned", perspective: item?.perspective ?? "",
    description: item?.description ?? "", department: item ? (item.department ?? "") : scope === "all" ? "" : myDepartment,
    startsOn: item?.starts_on ?? "", endsOn: item?.ends_on ?? "", reviewOn: item?.review_on ?? "",
    budget: text(f.budget), spent: text(f.spent), currency: f.currency || shared.tenant.currency, unit: f.unit ?? "", start: text(f.start), target: text(f.target), actual: text(f.actual),
    likelihood: text(f.likelihood), impact: text(f.impact), mitigation: f.mitigation ?? "", expected: f.expected ?? "", evidence: f.evidence ?? "",
    kpiIds: item?.kpi_ids ?? [], projectIds: item?.project_ids ?? [], commitmentIds: item?.commitment_ids ?? [], dependsOn: item?.depends_on ?? [],
  }));
  const set = (patch: Partial<typeof form>) => setForm((v) => ({ ...v, ...patch }));
  const { busy, error, run } = useSubmit();
  const { pushToast } = useToast();
  const others = items.filter((i) => i.id !== item?.id);
  const risk = form.kind === "risk";

  // Links the person cannot see are not listed here, but are kept when saving.
  const links = (ids: string[], options: Array<{ id: string; label: string }>, change: (next: string[]) => void, legend: string) => {
    const shown = new Set(options.map((o) => o.id));
    return <CheckList legend={legend} options={options} value={ids.filter((id) => shown.has(id))} onChange={(next) => change([...ids.filter((id) => !shown.has(id)), ...next])} />;
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    void run(async () => {
      const { id } = await api<{ id: string }>("/api/v1/strategy", "POST", {
        ...(item && { id: item.id, version: item.version }),
        title: form.title, kind: form.kind, parentId: form.parentId || null, ownerId: form.ownerId || null, status: form.status, perspective: form.perspective || null,
        description: form.description, department: form.department, startsOn: form.startsOn || null, endsOn: form.endsOn || null, reviewOn: form.reviewOn || null,
        facts: {
          budget: num(form.budget), spent: num(form.spent), currency: form.budget || form.spent ? form.currency.toUpperCase() : "", unit: form.unit, start: num(form.start), target: num(form.target), actual: num(form.actual),
          likelihood: num(form.likelihood), impact: num(form.impact), mitigation: form.mitigation, expected: form.expected, evidence: form.evidence,
        },
        kpiIds: form.kpiIds, projectIds: form.projectIds, commitmentIds: form.commitmentIds, dependsOn: form.dependsOn,
      });
      pushToast("Saved");
      await onSaved(id);
    });
  };

  const riskFields = (
    <>
      <div className="grid grid-cols-2 gap-3">
        {(["likelihood", "impact"] as const).map((key) => (
          <SelectField key={key} label={key === "likelihood" ? "Likelihood (1 low, 5 high)" : "Impact (1 low, 5 high)"} value={form[key]} onChange={(e) => set({ [key]: e.target.value })}>
            <option value="">Not set</option>
            {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
          </SelectField>
        ))}
      </div>
      <TextArea label="Mitigation" maxLength={4000} value={form.mitigation} onChange={(e) => set({ mitigation: e.target.value })} />
    </>
  );

  return (
    <Drawer open onClose={onClose} title={item ? "Change item" : "New strategy item"}>
      <form onSubmit={submit} className="space-y-3">
        <Field label="Title" autoFocus required maxLength={300} value={form.title} onChange={(e) => set({ title: e.target.value })} />
        <div className="grid grid-cols-2 gap-3">
          <SelectField label="Kind" value={form.kind} onChange={(e) => set({ kind: e.target.value as Kind })}>
            {Object.entries(kindLabels).filter(([k]) => scope === "all" || k === item?.kind || (k !== "vision" && k !== "mission")).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </SelectField>
          <SelectField label="Status" value={form.status} onChange={(e) => set({ status: e.target.value as Item["status"] })}>
            {Object.entries(statusLabels).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </SelectField>
        </div>
        <SelectField label="Sits below" value={form.parentId} onChange={(e) => set({ parentId: e.target.value })}>
          <option value="">Nothing (top level)</option>
          {others.map((i) => <option key={i.id} value={i.id}>{kindLabels[i.kind]}: {i.title}</option>)}
        </SelectField>
        <div className="grid grid-cols-2 gap-3">
          <SelectField label="Owner" value={form.ownerId} onChange={(e) => set({ ownerId: e.target.value })}>
            <option value="">No owner</option>
            {shared.members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </SelectField>
          <SelectField label="Perspective" value={form.perspective} onChange={(e) => set({ perspective: e.target.value as Item["perspective"] & string })}>
            <option value="">None</option>
            {Object.entries(perspectiveLabels).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </SelectField>
        </div>
        {risk ? riskFields : null}
        <More>
          <TextArea label="Description" maxLength={4000} value={form.description} onChange={(e) => set({ description: e.target.value })} />
          <SelectField label="Department" value={form.department} onChange={(e) => set({ department: e.target.value })}>
            <option value="">None</option>
            {form.department && !shared.units.some((u) => u.name === form.department) ? <option>{form.department}</option> : null}
            {shared.units.map((u) => <option key={u.id}>{u.name}</option>)}
          </SelectField>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Starts" type="date" value={form.startsOn} onChange={(e) => set({ startsOn: e.target.value })} />
            <Field label="Ends" type="date" min={form.startsOn || undefined} value={form.endsOn} onChange={(e) => set({ endsOn: e.target.value })} />
          </div>
          <Field label="Next review" type="date" value={form.reviewOn} onChange={(e) => set({ reviewOn: e.target.value })} />
          <div className="grid grid-cols-3 gap-2">
            <Field label="Start value" type="number" step="any" value={form.start} onChange={(e) => set({ start: e.target.value })} />
            <Field label="Target" type="number" step="any" value={form.target} onChange={(e) => set({ target: e.target.value })} />
            <Field label="Actual" type="number" step="any" value={form.actual} onChange={(e) => set({ actual: e.target.value })} />
          </div>
          <Field label="Unit of the values" maxLength={20} value={form.unit} onChange={(e) => set({ unit: e.target.value })} />
          <div className="grid grid-cols-3 gap-2">
            <Field label="Budget" type="number" step="any" value={form.budget} onChange={(e) => set({ budget: e.target.value })} />
            <Field label="Spent" type="number" step="any" value={form.spent} onChange={(e) => set({ spent: e.target.value })} />
            <Field label="Currency" maxLength={3} pattern="[A-Za-z]{3}" value={form.currency} onChange={(e) => set({ currency: e.target.value })} />
          </div>
          {!risk ? riskFields : null}
          <TextArea label="Intended result" maxLength={4000} value={form.expected} onChange={(e) => set({ expected: e.target.value })} />
          <TextArea label="Evidence" hint="Needed before an initiative or benefit can be marked achieved." maxLength={4000} value={form.evidence} onChange={(e) => set({ evidence: e.target.value })} />
          <FormError message={kpis.error ?? commitments.error} />
          {links(form.kpiIds, (kpis.data?.kpis ?? []).map((k) => ({ id: k.id, label: k.name })), (kpiIds) => set({ kpiIds }), "KPIs")}
          {links(form.projectIds, data.projects.map((p) => ({ id: p.id, label: p.name })), (projectIds) => set({ projectIds }), "Projects")}
          {links(form.commitmentIds, (commitments.data?.commitments ?? []).map((c) => ({ id: c.id, label: `${c.ref} ${c.data.title ?? ""}` })), (commitmentIds) => set({ commitmentIds }), "Commitments")}
          {links(form.dependsOn, others.map((i) => ({ id: i.id, label: i.title })), (dependsOn) => set({ dependsOn }), "Depends on")}
        </More>
        <FormError message={error} />
        <div className="flex gap-2">
          <SubmitButton busy={busy} className="btn btn-primary">Save</SubmitButton>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
        </div>
      </form>
    </Drawer>
  );
}
