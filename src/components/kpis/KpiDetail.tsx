"use client";

import Link from "next/link";
import { useState } from "react";
import { Field, FormError, SubmitButton, useSubmit } from "@/components/account/AccountShell";
import { TableCard, EmptyRow } from "@/components/admin/shared";
import { TextArea } from "@/components/issues/shared";
import { todayIn } from "@/components/trackers/ui";
import { PageHeader } from "@/components/ui/PageHeader";
import { api, WorkspacePayload } from "@/state/shared-sync";
import { KpiForm } from "./KpiForm";
import { figure, frequencyLabels, KpiItem, periodLabel, ratingChip, ratingLabels, ratingOf } from "./shared";
import { TrendChart } from "./TrendChart";

export function Latest({ kpi }: { kpi: KpiItem }) {
  const now = kpi.now;
  if (now.missing)
    return (
      <p className="text-sm">
        <span className="font-medium">No figure for this period</span>
        {now.period ? <span className="block text-xs text-[var(--ink-3)]">Last: {figure(now.value, kpi.unit)} ({periodLabel(now.period, kpi.frequency)})</span> : null}
      </p>
    );
  return (
    <div>
      <p className="text-2xl font-semibold">{figure(now.value, kpi.unit)}</p>
      <p className="flex flex-wrap gap-1.5">
        {now.rating ? <span className={ratingChip[now.rating]}>{ratingLabels[now.rating]}</span> : null}
        <span className="chip">{now.validated ? "Validated" : "Not validated"}</span>
      </p>
      <p className="mt-1 text-xs text-[var(--ink-3)]">{periodLabel(now.period!, kpi.frequency)}</p>
    </div>
  );
}

function EnterFigure({ kpi, today, reload }: { kpi: KpiItem; today: string; reload: () => Promise<void> }) {
  const empty = { date: today, value: "", note: "", evidence: "" };
  const [v, setValues] = useState(empty);
  const [saved, setSaved] = useState("");
  const { busy, error, run } = useSubmit();
  return (
    <form
      className="card card-pad space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        setSaved("");
        void run(async () => {
          const { period } = await api<{ period: string }>("/api/v1/kpis/readings", "POST", { kpiId: kpi.id, date: v.date, value: Number(v.value), note: v.note, evidence: v.evidence });
          setValues(empty);
          setSaved(`Saved for ${periodLabel(period, kpi.frequency)}.`);
          await reload();
        });
      }}
    >
      <h3 className="text-sm font-semibold">Enter a figure</h3>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Date" type="date" required max={today} hint="Any day in the period. A second entry replaces the first." value={v.date} onChange={(e) => setValues({ ...v, date: e.target.value })} />
        <Field label={`Figure${kpi.unit ? ` (${kpi.unit})` : ""}`} type="number" step="any" required value={v.value} onChange={(e) => setValues({ ...v, value: e.target.value })} />
      </div>
      <TextArea label="Note (optional)" rows={2} maxLength={2000} value={v.note} onChange={(e) => setValues({ ...v, note: e.target.value })} />
      <Field label="Evidence (optional)" maxLength={2000} hint="A link or a reference." value={v.evidence} onChange={(e) => setValues({ ...v, evidence: e.target.value })} />
      <FormError message={error} />
      {saved ? <p role="status" className="text-sm text-[var(--good-ink)]">{saved}</p> : null}
      <SubmitButton busy={busy} className="btn btn-primary">Save figure</SubmitButton>
    </form>
  );
}

export function KpiDetail({ kpi, shared, reload }: { kpi: KpiItem; shared: WorkspacePayload; reload: () => Promise<void> }) {
  const [editing, setEditing] = useState(false);
  const confirm = useSubmit();
  const history = [...kpi.readings].reverse();
  const facts: Array<[string, string]> = [
    ["Definition", kpi.definition || "—"], ["Formula", kpi.formula || "—"], ["Source", kpi.tracker_id ? "Follows a tracker" : kpi.source || "—"],
    ["Target", `${figure(kpi.target, kpi.unit)} (${kpi.direction === "higher" ? "higher" : "lower"} is better; off target ${kpi.direction === "higher" ? "below" : "above"} ${figure(kpi.amber, kpi.unit)})`],
    ["How often", frequencyLabels[kpi.frequency]], ["Department", kpi.department ?? "Company-wide"], ["Owner", kpi.owner ?? "No owner"], ["Validator", kpi.validator ?? "No validator"],
  ];
  return (
    <div className="space-y-4">
      <Link href="/kpis" className="btn btn-sm no-print">All KPIs</Link>
      <PageHeader title={kpi.name} actions={kpi.can.edit ? <button type="button" className="btn" onClick={() => setEditing(true)}>Edit</button> : null} />
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card card-pad min-w-0 space-y-3">
          <Latest kpi={kpi} />
          <TrendChart readings={kpi.readings} frequency={kpi.frequency} />
        </section>
        <dl className="card card-pad min-w-0 space-y-2 text-sm">
          {facts.map(([label, value]) => <div key={label}><dt className="text-xs font-medium text-[var(--ink-3)]">{label}</dt><dd className="whitespace-pre-wrap break-words">{value}</dd></div>)}
          {kpi.tracker_id ? <Link href={`/trackers?id=${encodeURIComponent(kpi.tracker_id)}`} className="underline">Open the tracker</Link> : null}
        </dl>
      </div>
      {kpi.can.record ? <EnterFigure kpi={kpi} today={todayIn(shared.tenant.timezone)} reload={reload} /> : null}
      <FormError message={confirm.error} />
      <TableCard title="History" head={["Period", "Figure", "Target", "Rating", "Note and evidence", "Entered by", "Validated"]}>
        {history.map((r) => {
          const rating = ratingOf(r.value, { direction: kpi.direction, target: r.target, amber: r.amber });
          return (
            <tr key={r.period} className="border-t border-[var(--line)] align-top">
              <th scope="row" className="whitespace-nowrap px-4 py-2.5 font-medium">{periodLabel(r.period, kpi.frequency)}</th>
              <td className="whitespace-nowrap px-4 py-2.5">{figure(r.value, kpi.unit)}</td>
              <td className="whitespace-nowrap px-4 py-2.5">{figure(r.target, kpi.unit)}</td>
              <td className="px-4 py-2.5"><span className={ratingChip[rating]}>{ratingLabels[rating]}</span></td>
              <td className="min-w-48 break-words px-4 py-2.5">{r.note}{r.evidence ? <span className="block text-xs text-[var(--ink-3)]">Evidence: {r.evidence}</span> : null}{!r.note && !r.evidence ? "—" : null}</td>
              <td className="whitespace-nowrap px-4 py-2.5">{r.origin === "tracker" ? "From the tracker" : (r.enteredBy ?? "—")}</td>
              <td className="whitespace-nowrap px-4 py-2.5">
                {r.validatedBy ? r.validatedBy : kpi.can.validate ? (
                  <button type="button" className="btn btn-sm" disabled={confirm.busy} onClick={() => void confirm.run(async () => { await api("/api/v1/kpis/readings", "PATCH", { kpiId: kpi.id, period: r.period }); await reload(); })}>Confirm figure</button>
                ) : "No"}
              </td>
            </tr>
          );
        })}
        {!history.length ? <EmptyRow columns={7}>No figures yet.</EmptyRow> : null}
      </TableCard>
      {editing ? <KpiForm kpi={kpi} shared={shared} onClose={() => setEditing(false)} onSaved={async () => { await reload(); setEditing(false); }} /> : null}
    </div>
  );
}
