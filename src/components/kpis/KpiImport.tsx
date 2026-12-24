"use client";

import { useId, useState } from "react";
import { FormError, useSubmit } from "@/components/account/AccountShell";
import { readFile } from "@/components/trackers/import-file";
import { plural } from "@/components/trackers/ui";
import { Drawer } from "@/components/ui/Drawer";
import { KpiFile, readKpiFile } from "@/lib/kpi-file";
import type { KpiImport as Result } from "@/server/kpi-import";
import { api } from "@/state/shared-sync";

const kinds = [["departments", "Departments"], ["kpis", "KPIs"], ["figures", "Past figures"]] as const;
const words = { added: "New", changed: "Changed", same: "No change" } as const;

function Lines({ title, lines, tone }: { title: string; lines: Result["problems"]; tone: string }) {
  if (!lines.length) return null;
  return (
    <section className={`rounded-lg px-3 py-2 text-sm ${tone}`}>
      <h3 className="mb-1 font-semibold">{title}</h3>
      <ul className="max-h-56 space-y-1 overflow-y-auto">
        {lines.map((l, i) => <li key={i} className="break-words"><strong>{l.sheet}, row {l.row}:</strong> {l.text}</li>)}
      </ul>
    </section>
  );
}

export function KpiImport({ onClose, onSaved }: { onClose: () => void; onSaved: () => Promise<void> }) {
  const id = useId();
  const { busy, error, setError, run } = useSubmit();
  const [file, setFile] = useState<KpiFile | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [done, setDone] = useState(false);
  const send = (body: KpiFile, preview: boolean) => api<Result>("/api/v1/kpis/import", "POST", { ...body, preview });
  const changes = result ? kinds.reduce((n, [k]) => n + result.counts[k].added + result.counts[k].changed, 0) : 0;
  const departments = [...new Set(result?.kpis.map((k) => k.department))].sort();

  const choose = (chosen: File | undefined) => {
    setFile(null);
    setResult(null);
    setDone(false);
    setError(null);
    if (chosen) void run(async () => {
      const found = readKpiFile(await readFile(chosen));
      if (!kinds.some(([k]) => found[k].length)) throw new Error("No filled-in rows were found. Use the template, and check the column headings are unchanged.");
      setResult(await send(found, true));
      setFile(found);
    });
  };

  return (
    <Drawer open onClose={onClose} title="Import departments and KPIs">
      <div className="space-y-4">
        <p className="text-sm text-[var(--ink-2)]">Fill in the <a className="underline" href="/titan-kpi-template.xlsx" download="Titan departments and KPIs.xlsx">Excel template</a>, then choose it here. Nothing is saved until you have checked it.</p>
        <div>
          <label htmlFor={id} className="mb-1 block text-xs font-medium text-[var(--ink-2)]">Excel (.xlsx) or CSV file</label>
          <input id={id} type="file" accept=".xlsx,.csv" className="input" disabled={busy} onChange={(e) => choose(e.target.files?.[0])} />
        </div>
        {busy ? <p role="status" className="text-sm text-[var(--ink-3)]">{result ? "Saving..." : "Checking the file..."}</p> : null}
        <FormError message={error} />
        {result ? (
          <>
            {done ? <p role="status" className="chip chip-good">Saved.</p> : <p className="text-sm font-semibold">{changes ? "This is what will be saved:" : "There is nothing new to save in this file."}</p>}
            <table className="w-full text-left text-sm">
              <thead><tr className="text-xs text-[var(--ink-3)]"><th scope="col" className="py-1">Sheet</th><th scope="col">New</th><th scope="col">Changed</th><th scope="col">No change</th></tr></thead>
              <tbody>
                {kinds.map(([k, label]) => <tr key={k} className="border-t border-[var(--line)]"><th scope="row" className="py-1 font-medium">{label}</th><td>{result.counts[k].added}</td><td>{result.counts[k].changed}</td><td>{result.counts[k].same}</td></tr>)}
              </tbody>
            </table>
            <Lines title={`${plural(result.problems.length, "row")} left out. Correct the file and choose it again to add ${result.problems.length === 1 ? "it" : "them"}.`} lines={result.problems} tone="bg-[var(--critical-soft)] text-[var(--critical-ink)]" />
            <Lines title="Please check" lines={result.notes} tone="bg-[var(--surface-2)]" />
            {departments.length ? (
              <section className="space-y-2">
                <h3 className="text-sm font-semibold">KPIs by department</h3>
                {departments.map((d) => (
                  <div key={d}>
                    <h4 className="kicker">{d}</h4>
                    <ul className="text-sm">{result.kpis.filter((k) => k.department === d).map((k) => <li key={k.name} className="flex justify-between gap-3 border-t border-[var(--line)] py-1"><span className="min-w-0 break-words">{k.name}</span><span className="shrink-0 text-xs text-[var(--ink-3)]">{words[k.change]}</span></li>)}</ul>
                  </div>
                ))}
              </section>
            ) : null}
            {done ? <button type="button" className="btn btn-primary" onClick={onClose}>Close</button> : changes && file ? (
              <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void run(async () => { setResult(await send(file, false)); setDone(true); await onSaved(); })}>Save {plural(changes, "change")}</button>
            ) : null}
          </>
        ) : null}
      </div>
    </Drawer>
  );
}
