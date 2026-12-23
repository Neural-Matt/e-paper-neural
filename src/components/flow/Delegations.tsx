"use client";

import { FormEvent, useState } from "react";
import { Field, FormError, SubmitButton, useSubmit } from "@/components/account/AccountShell";
import { LoadState, SelectField } from "@/components/admin/shared";
import { CheckList } from "@/components/commitments/fields";
import { formatDay } from "@/components/commitments/shared";
import { useLoad } from "@/components/issues/shared";
import { money, More, todayIn } from "@/components/trackers/ui";
import { useToast } from "@/components/ui/Toast";
import { can } from "@/server/permissions";
import { api, WorkspacePayload } from "@/state/shared-sync";
import { Delegation, Workflow } from "./model";

export function Delegations({ shared }: { shared: WorkspacePayload }) {
  const me = shared.member.id;
  const today = todayIn(shared.tenant.timezone);
  const list = useLoad<{ delegations: Delegation[] }>("/api/v1/delegations");
  const flows = useLoad<{ workflows: Workflow[] }>("/api/v1/workflows");
  const { busy, error, run } = useSubmit();
  const { pushToast } = useToast();
  const empty = { toId: "", startsOn: today, endsOn: "", every: true, workflowIds: [] as string[], limit: "", currency: shared.tenant.currency, reason: "" };
  const [form, setForm] = useState(empty);
  const set = (patch: Partial<typeof empty>) => setForm((f) => ({ ...f, ...patch }));
  const workflows = flows.data?.workflows ?? [];
  const typeNames = (ids: string[]) => (ids.length ? ids.map((id) => workflows.find((w) => w.id === id)?.name ?? "another workflow").join(", ") : "every kind of request");
  const words = (d: { to: string; from?: string; startsOn: string; endsOn: string; workflowIds: string[]; limitAmount: number | null; currency: string }) =>
    `${d.to} can approve, reject or send back for ${d.from ?? "you"}: ${typeNames(d.workflowIds)}${d.limitAmount ? `, only where the amount is in ${d.currency} and no more than ${money(d.limitAmount, d.currency)}` : ""}, from ${formatDay(d.startsOn)} to ${formatDay(d.endsOn)}.`;
  const to = shared.members.find((m) => m.id === form.toId);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    void run(async () => {
      if (!form.every && !form.workflowIds.length) throw new Error("Choose at least one request type, or hand over every kind.");
      await api("/api/v1/delegations", "POST", { toId: form.toId, startsOn: form.startsOn, endsOn: form.endsOn, workflowIds: form.every ? [] : form.workflowIds, limitAmount: form.limit ? Number(form.limit) : null, currency: form.limit ? form.currency.toUpperCase() : "", reason: form.reason });
      pushToast("Approval authority handed over");
      setForm(empty);
      await list.reload();
    });
  };
  const end = (d: Delegation) => {
    if (busy || !window.confirm(`End this now? ${d.to} will no longer be able to approve for ${d.fromId === me ? "you" : d.from}.`)) return;
    void run(async () => {
      await api("/api/v1/delegations", "DELETE", { id: d.id });
      pushToast("Delegation ended");
      await list.reload();
    });
  };

  const all = list.data?.delegations ?? [];
  const mine = all.filter((d) => d.fromId === me);
  const groups: Array<[string, Delegation[]]> = [
    ["Active now", mine.filter((d) => d.status === "active")],
    ["Starting later", mine.filter((d) => d.status === "not started")],
    ["Past", mine.filter((d) => d.status === "expired" || d.status === "ended early")],
    ["Handed to you", all.filter((d) => d.toId === me)],
    ["Between other people", all.filter((d) => d.fromId !== me && d.toId !== me)],
  ];

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,24rem)_minmax(0,1fr)]">
      <form onSubmit={submit} className="card card-pad space-y-3 self-start">
        <h3 className="text-sm font-semibold">Hand over your approvals</h3>
        <SelectField label="To" required value={form.toId} onChange={(e) => set({ toId: e.target.value })}>
          <option value="">Choose a person</option>
          {shared.members.filter((m) => m.id !== me).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </SelectField>
        <div className="grid grid-cols-2 gap-3">
          <Field label="From" type="date" required value={form.startsOn} onChange={(e) => set({ startsOn: e.target.value })} />
          <Field label="Until" type="date" required min={form.startsOn > today ? form.startsOn : today} value={form.endsOn} onChange={(e) => set({ endsOn: e.target.value })} />
        </div>
        <Field label="Reason" required minLength={3} maxLength={500} placeholder="Such as leave or travel" value={form.reason} onChange={(e) => set({ reason: e.target.value })} />
        <More>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={form.every} onChange={(e) => set({ every: e.target.checked })} />
            Every kind of request
          </label>
          {!form.every ? <CheckList legend="Request types" options={workflows.map((w) => ({ id: w.id, label: w.name }))} value={form.workflowIds} onChange={(workflowIds) => set({ workflowIds })} /> : null}
          <div className="grid grid-cols-2 gap-3">
            <Field label="Amount limit (optional)" type="number" min={0.01} step="any" value={form.limit} onChange={(e) => set({ limit: e.target.value })} />
            <Field label="Currency" maxLength={3} pattern="[A-Za-z]{3}" value={form.currency} onChange={(e) => set({ currency: e.target.value })} />
          </div>
          {form.limit ? <p className="text-xs text-[var(--ink-3)]">With a limit, requests without an amount or in another currency are not handed over.</p> : null}
        </More>
        {to && form.endsOn ? (
          <p className="rounded-lg bg-[var(--surface-2)] px-3 py-2 text-sm" aria-live="polite">
            {words({ to: to.name, startsOn: form.startsOn, endsOn: form.endsOn, workflowIds: form.every ? [] : form.workflowIds, limitAmount: form.limit ? Number(form.limit) : null, currency: form.currency.toUpperCase() })} You can still approve yourself. It ends on its own.
          </p>
        ) : null}
        <FormError message={error} />
        <SubmitButton busy={busy} className="btn btn-primary">Hand over</SubmitButton>
      </form>
      <div className="min-w-0 space-y-4">
        {!list.data ? (
          <LoadState error={list.error} retry={() => void list.reload()} />
        ) : (
          <>
            <FormError message={list.error} />
            {groups.filter(([title, rows]) => rows.length || title === "Active now").map(([title, rows]) => (
              <section key={title} className="card card-pad space-y-2">
                <h3 className="text-sm font-semibold">{title}</h3>
                {rows.map((d) => (
                  <div key={d.id} className="flex flex-wrap items-start justify-between gap-2 border-t border-[var(--line)] pt-2 text-sm">
                    <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                      <p>{words({ ...d, to: d.toId === me ? "You" : d.to, from: d.fromId === me ? undefined : d.from })}</p>
                      <p className="text-xs text-[var(--ink-3)]">{d.reason} · {d.status} · {d.decisions} {d.decisions === 1 ? "decision" : "decisions"} made under it</p>
                    </div>
                    {(d.fromId === me || can(shared.member.permissions, "tenant.manage")) && (d.status === "active" || d.status === "not started") ? (
                      <button type="button" className="btn btn-sm" disabled={busy} onClick={() => end(d)}>End now</button>
                    ) : null}
                  </div>
                ))}
                {!rows.length ? <p className="text-sm text-[var(--ink-3)]">None.</p> : null}
              </section>
            ))}
          </>
        )}
      </div>
    </div>
  );
}
