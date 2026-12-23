"use client";

import { useState } from "react";
import { Field, FormError, SubmitButton, useSubmit } from "@/components/account/AccountShell";
import { TextArea } from "@/components/issues/shared";
import { More } from "@/components/trackers/ui";
import { Drawer } from "@/components/ui/Drawer";
import { api } from "@/state/shared-sync";
import { Contract, ContractPeriod, monthLabel } from "./shared";

export type PeriodAction = "deliver" | "money" | "reconcile";
const titles = { deliver: "Record delivery", money: "Money", reconcile: "Reconcile" };
const text = (n: number | null | undefined) => (n === null || n === undefined ? "" : String(n));
const number = (s: string) => (s === "" ? null : Number(s));

function fieldsFor(period: ContractPeriod | undefined) {
  return {
    entitled: text(period?.entitled), delivered: text(period?.delivered), deliveryNote: period?.delivery_note ?? "", earned: text(period?.earned), deductions: period?.deductions ? String(period.deductions) : "",
    invoiceRef: period?.invoice_ref ?? "", invoiced: text(period?.invoiced), invoiceDue: period?.invoice_due ?? "", paid: text(period?.paid), note: period?.note ?? "",
  };
}

export function PeriodForm({ contract, action, month: initialMonth, onClose, onSaved }: { contract: Contract; action: PeriodAction; month: string; onClose: () => void; onSaved: () => Promise<void> }) {
  const at = (month: string) => contract.periods.find((p) => p.period === month);
  const [month, setMonth] = useState(initialMonth);
  const [v, setValues] = useState(() => ({ ...fieldsFor(at(initialMonth)), ...(action === "reconcile" ? { note: "" } : {}) }));
  const set = (key: keyof typeof v) => (e: { target: { value: string } }) => setValues((now) => ({ ...now, [key]: e.target.value }));
  const { busy, error, run } = useSubmit();
  const period = at(month);
  const money = `(${contract.currency})`;
  const amount = (label: string, key: keyof typeof v) => <Field label={label} type="number" min={0} step="0.01" value={v[key]} onChange={set(key)} />;

  const save = () =>
    run(async () => {
      const target = { action, contractId: contract.id, period: month };
      await api("/api/v1/contracts/periods", "POST",
        action === "deliver" ? { ...target, entitled: number(v.entitled), delivered: number(v.delivered), deliveryNote: v.deliveryNote }
          : action === "money" ? { ...target, earned: number(v.earned), deductions: Number(v.deductions || 0), invoiceRef: v.invoiceRef, invoiced: number(v.invoiced), invoiceDue: v.invoiceDue || null, paid: number(v.paid), note: v.note }
            : { ...target, note: v.note });
      await onSaved();
    });

  return (
    <Drawer open onClose={onClose} title={titles[action]} subtitle={`${contract.client}, ${contract.ref}`}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        {action === "reconcile" ? <p className="text-sm">{monthLabel(month)}</p> : (
          <Field
            label="Month" type="month" required min={contract.start_date.slice(0, 7)} max={contract.end_date.slice(0, 7)} value={month}
            onChange={(e) => { setMonth(e.target.value); setValues(fieldsFor(at(e.target.value))); }}
          />
        )}
        {action === "deliver" ? (
          <>
            <Field label="Quantity delivered" type="number" step="any" value={v.delivered} onChange={set("delivered")} />
            {amount(`Contract amount for the month ${money}`, "entitled")}
            <TextArea label="Note" maxLength={2000} value={v.deliveryNote} onChange={set("deliveryNote")} />
            {period?.verified_at ? <p className="text-xs text-[var(--warn-ink)]">Saving removes the verification and sign-off for this month.</p> : null}
          </>
        ) : action === "money" ? (
          <>
            {amount(`Earned ${money}`, "earned")}
            {amount(`Invoiced ${money}`, "invoiced")}
            {amount(`Paid ${money}`, "paid")}
            <More open={Boolean(period?.invoice_ref || period?.deductions)}>
              <Field label="Invoice reference" maxLength={100} value={v.invoiceRef} onChange={set("invoiceRef")} />
              <Field label="Invoice due date" type="date" value={v.invoiceDue} onChange={set("invoiceDue")} />
              {amount(`Deductions ${money}`, "deductions")}
              <TextArea label="Note" maxLength={2000} value={v.note} onChange={set("note")} />
            </More>
          </>
        ) : (
          <>
            {period?.issues.length ? <ul className="list-disc pl-5 text-sm text-[var(--warn-ink)]">{period.issues.map((i) => <li key={i.text}>{i.text}</li>)}</ul> : null}
            <TextArea label="Note" hint="Needed when something does not match or is not paid in full." maxLength={2000} value={v.note} onChange={set("note")} />
          </>
        )}
        <FormError message={error} />
        <SubmitButton busy={busy} className="btn btn-primary">{action === "reconcile" ? "Sign off the month" : "Save"}</SubmitButton>
      </form>
    </Drawer>
  );
}
