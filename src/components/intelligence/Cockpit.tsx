"use client";

import Link from "next/link";
import { ReactNode, useState } from "react";
import { FormError } from "@/components/account/AccountShell";
import { LoadState } from "@/components/admin/shared";
import { formatWhen, useLoad } from "@/components/issues/shared";
import { cn } from "@/lib/utils";
import type { Fact, Need } from "@/server/intelligence";
import type { WorkspacePayload } from "@/state/shared-sync";
import { FactList, InsightCard, Intelligence } from "./FactList";

const needs: Array<[Need, string, string]> = [["urgent", "Urgent intervention", "Nothing is critical."], ["decision", "Needs a decision", "No decisions are waiting."], ["action", "Needs action", "Nothing needs action."], ["aware", "For awareness", "Nothing else to note."]];
const counts: Array<[string, string, (f: Fact) => boolean]> = [
  ["Pending approvals", "/approvals", (f) => f.kind === "Waiting for your approval"],
  ["Pending decisions", "/action-centre?tab=decisions", (f) => f.kind === "Waiting for a decision"],
  ["Overdue commitments", "/commitments", (f) => f.kind === "Overdue commitment"],
  ["Issues past deadline", "/issues", (f) => f.kind === "Issue past its deadline"],
  ["KPIs below the limit", "/kpis", (f) => f.id.startsWith("kpi:") && f.severity === "critical"],
  ["Renewal decisions", "/contracts", (f) => f.kind === "Renewal decision"],
  ["Overdue invoices", "/finance", (f) => f.kind === "Overdue invoice"],
  ["Strategy off course", "/strategy", (f) => f.area === "strategy"],
  ["Reports not submitted", "/updates?tab=reports", (f) => f.kind === "Reports not submitted"],
  ["Missing KPI figures", "/kpis", (f) => f.kind === "Missing figure"],
];
const panels = { attention: "Requires my attention", counts: "Key counts", insights: "Linked warnings", health: "Enterprise health" } as const;
type Panel = keyof typeof panels;

export function Cockpit({ shared }: { shared: WorkspacePayload }) {
  const key = `titan-cockpit:${shared.tenant.id}:${shared.member.id}`;
  const { data, at, error, reload } = useLoad<Intelligence>("/api/v1/intelligence");
  const [mine, setMine] = useState(true);
  const [need, setNeed] = useState<Need>("urgent");
  const [editing, setEditing] = useState(false);
  const [hidden, setHidden] = useState<Panel[]>(() => {
    try { const saved: unknown = JSON.parse(window.localStorage.getItem(key) ?? "[]"); return Array.isArray(saved) ? saved.filter((p): p is Panel => p in panels) : []; } catch { return []; }
  });
  const toggle = (p: Panel) => {
    const next = hidden.includes(p) ? hidden.filter((x) => x !== p) : [...hidden, p];
    setHidden(next);
    try { window.localStorage.setItem(key, JSON.stringify(next)); } catch { /* The choice then lasts until the page is closed. */ }
  };
  if (!data) return <LoadState error={error} retry={() => void reload()} />;

  const wanted = data.facts.filter((f) => f.kind !== "On target" && (!mine || f.mine));
  const of = (n: Need) => wanted.filter((f) => f.need === n);
  // Opens on the most serious group that has something in it.
  const current = of(need).length ? need : (needs.find(([n]) => of(n).length)?.[0] ?? need);
  const show = (p: Panel, node: ReactNode) => (hidden.includes(p) ? null : node);

  return (
    <section aria-label="My cockpit" className="space-y-5">
      <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--ink-3)]">
        <p className="mr-auto">Read from your records at {formatWhen(new Date(at).toISOString(), shared.tenant.timezone)}.{data.missing.length ? ` ${data.missing.length} ${data.missing.length === 1 ? "KPI has" : "KPIs have"} no current figure.` : ""}</p>
        <Link href="/departments" className="btn btn-sm">Departments</Link>
        <button type="button" className="btn btn-sm" onClick={() => void reload()}>Reload</button>
        <button type="button" className="btn btn-sm" aria-expanded={editing} onClick={() => setEditing((v) => !v)}>Choose panels</button>
      </div>
      <FormError message={error} />
      {editing ? (
        <fieldset className="card card-pad flex flex-wrap gap-4 text-sm">
          <legend className="sr-only">Panels to show</legend>
          {(Object.keys(panels) as Panel[]).map((p) => <label key={p} className="flex items-center gap-2"><input type="checkbox" checked={!hidden.includes(p)} onChange={() => toggle(p)} /> {panels[p]}</label>)}
          <p className="w-full text-xs text-[var(--ink-3)]">Saved on this device.</p>
        </fieldset>
      ) : null}
      {show("attention", (
        <article className="card card-pad">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="mr-auto text-base font-semibold">{mine ? "Requires my attention" : "Everything I can see"}</h3>
            <div className="seg" role="group" aria-label="Whose items">
              <button type="button" aria-pressed={mine} data-active={mine} onClick={() => setMine(true)}>Mine</button>
              <button type="button" aria-pressed={!mine} data-active={!mine} onClick={() => setMine(false)}>Everything</button>
            </div>
          </div>
          <div className="my-3 flex flex-wrap gap-1.5" role="group" aria-label="What it needs">
            {needs.map(([n, label]) => <button key={n} type="button" aria-pressed={current === n} className={cn("btn btn-sm", current === n && "btn-primary")} onClick={() => setNeed(n)}>{label} ({of(n).length})</button>)}
          </div>
          <FactList facts={of(current)} empty={needs.find(([n]) => n === current)![2]} />
        </article>
      ))}
      {show("counts", (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-5" role="group" aria-label="Key counts">
          {counts.map(([label, href, test]) => { const n = data.facts.filter(test).length; return (
            <Link key={label} href={href} className="card p-3.5 hover:border-[var(--accent)]"><span className={cn("block text-2xl font-semibold tabular-nums", n > 0 && "text-[var(--critical-ink)]")}>{n}</span><span className="text-xs text-[var(--ink-3)]">{label}</span></Link>
          ); })}
        </div>
      ))}
      {show("insights", data.insights.length ? (
        <article className="card card-pad space-y-3">
          <div><h3 className="text-base font-semibold">Linked warnings</h3><p className="text-xs text-[var(--ink-3)]">Problems in different areas that show up together. Found by fixed rules, not AI.</p></div>
          {data.insights.slice(0, 5).map((i) => <InsightCard key={i.id} insight={i} />)}
        </article>
      ) : null)}
      {show("health", (
        <article className="card card-pad text-sm">
          <h3 className="font-semibold">Enterprise health</h3>
          {data.health ? (
            <p className="mt-1">{data.health.score === null ? "Not known: the scorecard has no current figures." : <><span className="text-2xl font-semibold tabular-nums">{Math.round(data.health.score)}</span> out of 100</>} <span className="text-[var(--ink-3)]">From the scorecard &ldquo;{data.health.name}&rdquo;, with figures for {Math.round(data.health.coverage)}% of its weight.</span> <Link className="underline" href="/kpis?view=scorecards">Open the scorecard</Link></p>
          ) : <p className="mt-1 text-[var(--ink-3)]">No scorecard is marked as enterprise health yet. <Link className="underline" href="/kpis?view=scorecards">Set one up</Link></p>}
        </article>
      ))}
    </section>
  );
}
