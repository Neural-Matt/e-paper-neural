"use client";

import { useState } from "react";
import { Field, FormError, SubmitButton, useSubmit } from "@/components/account/AccountShell";
import { SelectField } from "@/components/admin/shared";
import { CheckList } from "@/components/commitments/fields";
import { TextArea, useLoad } from "@/components/issues/shared";
import { departmentsOf } from "@/components/kpis/shared";
import { More } from "@/components/trackers/ui";
import { Drawer } from "@/components/ui/Drawer";
import { api, WorkspacePayload } from "@/state/shared-sync";
import { Contract, feeLabels, statusLabels } from "./shared";

/** The API saves a contract whole, so every field is sent back. */
export const contractInput = (c: Contract) => ({
  id: c.id, version: c.version, ref: c.ref, client: c.client, title: c.title, currency: c.currency, value: c.value, feeType: c.fee_type, startDate: c.start_date, endDate: c.end_date, noticeDays: c.notice_days,
  terms: c.terms, penalties: c.penalties, resources: c.resources, disputes: c.disputes, obligations: c.obligations, kpiIds: c.kpi_ids, ownerId: c.owner_id, department: c.department ?? "", status: c.status, portalMembers: c.portal_members,
});

export function ContractForm({ contract, shared, onClose, onSaved }: { contract: Contract | null; shared: WorkspacePayload; onClose: () => void; onSaved: (id: string) => Promise<void> }) {
  const mine = shared.member.permissions.resources.commercial?.write === "department" ? (shared.members.find((m) => m.id === shared.member.id)?.department ?? "") : "";
  const [v, setValues] = useState(() => ({
    ref: contract?.ref ?? "", client: contract?.client ?? "", title: contract?.title ?? "", currency: contract?.currency ?? shared.tenant.currency, value: contract?.value?.toString() ?? "", feeType: contract?.fee_type ?? "fixed",
    startDate: contract?.start_date ?? "", endDate: contract?.end_date ?? "", noticeDays: String(contract?.notice_days ?? 90), terms: contract?.terms ?? "", penalties: contract?.penalties ?? "", resources: contract?.resources ?? "", disputes: contract?.disputes ?? "",
    obligations: contract?.obligations ?? [], kpiIds: contract?.kpi_ids ?? [], ownerId: contract ? (contract.owner_id ?? "") : shared.member.id, department: contract ? (contract.department ?? "") : mine, status: contract?.status ?? "active", portalMembers: contract?.portal_members ?? [],
  }));
  const set = (patch: Partial<typeof v>) => setValues((now) => ({ ...now, ...patch }));
  const { data: kpis } = useLoad<{ kpis: Array<{ id: string; name: string }> }>("/api/v1/kpis");
  const { busy, error, run } = useSubmit();
  const setObligation = (id: string, patch: Partial<(typeof v.obligations)[number]>) => set({ obligations: v.obligations.map((o) => (o.id === id ? { ...o, ...patch } : o)) });

  return (
    <Drawer open onClose={onClose} title={contract ? "Edit contract" : "New contract"}>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            const { id } = await api<{ id: string }>("/api/v1/contracts", "POST", { ...v, id: contract?.id, version: contract?.version, value: v.value === "" ? null : Number(v.value), noticeDays: Number(v.noticeDays), ownerId: v.ownerId || null });
            await onSaved(id);
          });
        }}
      >
        <Field label="Client" required maxLength={200} value={v.client} onChange={(e) => set({ client: e.target.value })} />
        <Field label="Title" required maxLength={200} value={v.title} onChange={(e) => set({ title: e.target.value })} />
        <div className="grid grid-cols-2 gap-3">
          <Field label="Reference" required maxLength={60} value={v.ref} onChange={(e) => set({ ref: e.target.value })} />
          <SelectField label="Status" value={v.status} onChange={(e) => set({ status: e.target.value })}>{Object.entries(statusLabels).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</SelectField>
          <Field label="Start date" type="date" required value={v.startDate} onChange={(e) => set({ startDate: e.target.value })} />
          <Field label="End date" type="date" required min={v.startDate || undefined} value={v.endDate} onChange={(e) => set({ endDate: e.target.value })} />
          <Field label="Value" type="number" min={0} step="0.01" value={v.value} onChange={(e) => set({ value: e.target.value })} />
          <Field label="Currency" required pattern="[A-Z]{3}" title="Three letters, such as ZMW" maxLength={3} value={v.currency} onChange={(e) => set({ currency: e.target.value.toUpperCase() })} />
        </div>
        <SelectField label="Owner" value={v.ownerId} onChange={(e) => set({ ownerId: e.target.value })}>
          <option value="">No owner</option>
          {shared.members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </SelectField>
        <More>
          <div className="grid grid-cols-2 gap-3">
            <SelectField label="Fee type" value={v.feeType} onChange={(e) => set({ feeType: e.target.value })}>{Object.entries(feeLabels).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</SelectField>
            <Field label="Notice period (days)" type="number" min={0} max={1000} required value={v.noticeDays} onChange={(e) => set({ noticeDays: e.target.value })} />
          </div>
          <SelectField label="Department" value={v.department} onChange={(e) => set({ department: e.target.value })}>
            <option value="">No department</option>
            {[...new Set([...departmentsOf(shared), v.department].filter(Boolean))].map((d) => <option key={d}>{d}</option>)}
          </SelectField>
          <TextArea label="Terms" maxLength={8000} value={v.terms} onChange={(e) => set({ terms: e.target.value })} />
          <TextArea label="Penalties" rows={2} maxLength={8000} value={v.penalties} onChange={(e) => set({ penalties: e.target.value })} />
          <TextArea label="Resources" rows={2} maxLength={8000} value={v.resources} onChange={(e) => set({ resources: e.target.value })} />
          <TextArea label="Open disputes" rows={2} maxLength={8000} hint="Leave empty when there is none." value={v.disputes} onChange={(e) => set({ disputes: e.target.value })} />
          <fieldset className="space-y-2">
            <legend className="mb-1 text-xs font-medium text-[var(--ink-2)]">Obligations</legend>
            {v.obligations.map((o, i) => (
              <div key={o.id} className="flex flex-wrap items-center gap-2">
                <input className="input min-w-0 basis-full" aria-label={`Obligation ${i + 1}`} required maxLength={1000} value={o.text} onChange={(e) => setObligation(o.id, { text: e.target.value })} />
                <input className="input !w-44" type="date" aria-label={`Due date of obligation ${i + 1}`} value={o.due ?? ""} onChange={(e) => setObligation(o.id, { due: e.target.value || null })} />
                <button type="button" className="btn btn-sm" onClick={() => set({ obligations: v.obligations.filter((x) => x.id !== o.id) })}>Remove</button>
              </div>
            ))}
            <button type="button" className="btn btn-sm" onClick={() => set({ obligations: [...v.obligations, { id: `o${Date.now().toString(36)}`, text: "", due: null, done: false }] })}>Add obligation</button>
          </fieldset>
          <CheckList legend="Linked KPIs" options={(kpis?.kpis ?? []).map((k) => ({ id: k.id, label: k.name }))} value={v.kpiIds} onChange={(kpiIds) => set({ kpiIds })} />
          <CheckList legend="Client users" hint="They see only the reports you publish for this contract." options={shared.members.filter((m) => m.id !== shared.member.id).map((m) => ({ id: m.id, label: `${m.name} (${m.email})` }))} value={v.portalMembers} onChange={(portalMembers) => set({ portalMembers })} />
        </More>
        <FormError message={error} />
        <SubmitButton busy={busy} className="btn btn-primary">{contract ? "Save" : "Create contract"}</SubmitButton>
      </form>
    </Drawer>
  );
}
