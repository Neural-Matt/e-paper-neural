"use client";

import Link from "next/link";
import { useState } from "react";
import { FormError, useSubmit } from "@/components/account/AccountShell";
import { EmptyRow, TableCard } from "@/components/admin/shared";
import { formatDay } from "@/components/commitments/shared";
import { Files } from "@/components/knowledge/Files";
import { figure, ratingChip, ratingLabels } from "@/components/kpis/shared";
import { money, num, todayIn } from "@/components/trackers/ui";
import { PageHeader } from "@/components/ui/PageHeader";
import { api, WorkspacePayload } from "@/state/shared-sync";
import { ContractForm, contractInput } from "./ContractForm";
import { PackList, PackPreview } from "./Packs";
import { PeriodAction, PeriodForm } from "./PeriodForm";
import { Contract, feeLabels, monthLabel, statusLabels } from "./shared";

const cell = "whitespace-nowrap px-3 py-2 align-top";

export function ContractDetail({ contract: c, shared, reload }: { contract: Contract; shared: WorkspacePayload; reload: () => Promise<void> }) {
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState<{ action: PeriodAction; month: string } | null>(null);
  const [packId, setPack] = useState<string | null>(null);
  const { busy, error, run } = useSubmit();
  const today = todayIn(shared.tenant.timezone);
  const pack = c.packs.find((p) => p.id === packId);
  if (pack) return <PackPreview contract={c} pack={pack} shared={shared} reload={reload} onClose={() => setPack(null)} />;

  const amount = (n: number | null) => (n === null ? "—" : money(n, c.currency));
  const latestMonth = [today.slice(0, 7), c.end_date.slice(0, 7)].sort()[0];
  const startMonth = latestMonth < c.start_date.slice(0, 7) ? c.start_date.slice(0, 7) : latestMonth;
  const facts: Array<[string, string]> = [
    ["Client", c.client], ["Reference", c.ref], ["Status", statusLabels[c.status]], ["Value", amount(c.value)], ["Fee type", feeLabels[c.fee_type]], ["Outstanding", amount(c.outstanding)],
    ["Start", formatDay(c.start_date)], ["End", formatDay(c.end_date)], ["Give notice by", `${formatDay(c.noticeBy)} (${c.notice_days} days' notice)`], ["Owner", c.owner ?? "No owner"], ["Department", c.department || "—"],
  ];
  const long: Array<[string, string]> = [["Terms", c.terms], ["Penalties", c.penalties], ["Resources", c.resources], ["Open disputes", c.disputes]];
  const toggle = (id: string, done: boolean) =>
    run(async () => {
      await api("/api/v1/contracts", "POST", { ...contractInput(c), obligations: c.obligations.map((o) => (o.id === id ? { ...o, done } : o)) });
      await reload();
    });
  const verify = (month: string) => {
    if (window.confirm(`Confirm that the delivery recorded for ${monthLabel(month)} is correct?`))
      void run(async () => { await api("/api/v1/contracts/periods", "POST", { action: "verify", contractId: c.id, period: month }); await reload(); });
  };

  return (
    <div className="space-y-4">
      <Link href="/contracts" className="btn btn-sm no-print">All contracts</Link>
      <PageHeader title={c.title} actions={c.can.edit ? <button type="button" className="btn" onClick={() => setEditing(true)}>Edit contract</button> : null} />
      {c.renewalRisk.length ? <p className="rounded-lg bg-[var(--warn-soft)] px-3 py-2 text-sm text-[var(--warn-ink)]">Renewal: {c.renewalRisk.join(". ")}.</p> : null}
      <FormError message={error} />
      <section className="card card-pad space-y-3">
        <dl className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
          {facts.map(([label, value]) => <div key={label}><dt className="text-xs text-[var(--ink-3)]">{label}</dt><dd className="break-words font-medium">{value}</dd></div>)}
        </dl>
        {long.filter(([, v]) => v).map(([label, value]) => <div key={label} className="text-sm"><h3 className="text-xs text-[var(--ink-3)]">{label}</h3><p className="whitespace-pre-wrap break-words">{value}</p></div>)}
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card card-pad min-w-0 space-y-2">
          <h3 className="text-sm font-semibold">Obligations</h3>
          {c.obligations.map((o) => (
            <label key={o.id} className="flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-1" checked={o.done} disabled={!c.can.edit || busy} onChange={(e) => void toggle(o.id, e.target.checked)} />
              <span className="min-w-0 break-words">
                {o.text}
                <span className="block text-xs text-[var(--ink-3)]">{o.done ? "Done" : o.due ? `Due ${formatDay(o.due)}` : "No due date"} {!o.done && o.due && o.due < today ? <span className="chip chip-critical">Overdue</span> : null}</span>
              </span>
            </label>
          ))}
          {!c.obligations.length ? <p className="text-sm text-[var(--ink-3)]">None recorded.</p> : null}
        </section>
        <section className="card card-pad min-w-0 space-y-2">
          <h3 className="text-sm font-semibold">Linked KPIs</h3>
          {c.kpis.map((k) => (
            <p key={k.id} className="text-sm">
              <Link href={`/kpis?id=${encodeURIComponent(k.id)}`} className="font-medium hover:underline">{k.name}</Link>{": "}
              {k.missing ? "No figure for this period" : `${figure(k.value, k.unit)} against ${figure(k.target, k.unit)} `}
              {k.rating ? <span className={ratingChip[k.rating]}>{ratingLabels[k.rating]}</span> : null}
            </p>
          ))}
          {!c.kpis.length ? <p className="text-sm text-[var(--ink-3)]">None linked, or none that you can see.</p> : null}
        </section>
      </div>

      <TableCard
        title="Month by month" description={`Contract, delivery, verified, earned, invoiced, paid, reconciled. Amounts in ${c.currency}.`}
        head={["Month", "Contract", "Delivered", "Verified", "Earned", "Invoiced", "Paid", "Reconciled", "To look at", "Actions"]}
        action={c.can.edit || c.can.finance ? (
          <div className="flex flex-wrap gap-2">
            {c.can.edit ? <button type="button" className="btn btn-sm" onClick={() => setForm({ action: "deliver", month: startMonth })}>Record delivery</button> : null}
            {c.can.finance ? <button type="button" className="btn btn-sm" onClick={() => setForm({ action: "money", month: startMonth })}>Enter money</button> : null}
          </div>
        ) : null}
      >
        {[...c.periods].reverse().map((p) => (
          <tr key={p.period} className="border-t border-[var(--line)]">
            <th scope="row" className={`${cell} font-medium`}>{monthLabel(p.period)}</th>
            <td className={cell}>{amount(p.entitled)}</td>
            <td className={cell}>{p.delivered === null ? "—" : num(p.delivered)}{p.delivery_note ? <span className="block max-w-48 whitespace-normal text-xs text-[var(--ink-3)]">{p.delivery_note}</span> : null}</td>
            <td className={cell}>{p.verified_at ? "Yes" : "No"}</td>
            <td className={cell}>{amount(p.earned)}{p.deductions ? <span className="block text-xs text-[var(--ink-3)]">less {amount(p.deductions)}</span> : null}</td>
            <td className={cell}>{amount(p.invoiced)}{p.invoice_ref ? <span className="block text-xs text-[var(--ink-3)]">{p.invoice_ref}</span> : null}{p.invoice_due ? <span className="block text-xs text-[var(--ink-3)]">due {formatDay(p.invoice_due)}</span> : null}</td>
            <td className={cell}>{amount(p.paid)}</td>
            <td className={cell}>{p.reconciled_at ? formatDay(p.reconciled_at) : "No"}{p.note ? <span className="block max-w-48 whitespace-normal text-xs text-[var(--ink-3)]">{p.note}</span> : null}</td>
            <td className="min-w-52 px-3 py-2 align-top">
              {p.issues.length ? <ul className="space-y-1 text-xs text-[var(--warn-ink)]">{p.issues.map((i) => <li key={i.text}>{i.text}{i.amount !== undefined ? `: ${amount(i.amount)}` : ""}</li>)}</ul> : "Nothing"}
            </td>
            <td className={cell}>
              <div className="flex gap-1">
                {c.can.edit ? <button type="button" className="btn btn-sm" aria-label={`Record delivery for ${monthLabel(p.period)}`} onClick={() => setForm({ action: "deliver", month: p.period })}>Delivery</button> : null}
                {c.can.edit && p.delivered !== null && !p.verified_at ? <button type="button" className="btn btn-sm" disabled={busy} aria-label={`Verify ${monthLabel(p.period)}`} onClick={() => verify(p.period)}>Verify</button> : null}
                {c.can.finance ? <button type="button" className="btn btn-sm" aria-label={`Money for ${monthLabel(p.period)}`} onClick={() => setForm({ action: "money", month: p.period })}>Money</button> : null}
                {c.can.finance && !p.reconciled_at ? <button type="button" className="btn btn-sm" aria-label={`Reconcile ${monthLabel(p.period)}`} onClick={() => setForm({ action: "reconcile", month: p.period })}>Reconcile</button> : null}
              </div>
            </td>
          </tr>
        ))}
        {!c.periods.length ? <EmptyRow columns={10}>No months recorded yet.</EmptyRow> : null}
      </TableCard>

      <section className="card card-pad space-y-2">
        <h3 className="text-sm font-semibold">Files</h3>
        <Files key={c.id} collection="contract" id={c.id} canAdd={c.can.edit} />
      </section>

      <PackList contract={c} today={today} reload={reload} onOpen={setPack} />

      {editing ? <ContractForm contract={c} shared={shared} onClose={() => setEditing(false)} onSaved={async () => { await reload(); setEditing(false); }} /> : null}
      {form ? <PeriodForm contract={c} action={form.action} month={form.month} onClose={() => setForm(null)} onSaved={async () => { await reload(); setForm(null); }} /> : null}
    </div>
  );
}
