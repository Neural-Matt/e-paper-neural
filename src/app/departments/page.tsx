"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { LoadState, SelectField } from "@/components/admin/shared";
import { BrowserOnly } from "@/components/commitments/BrowserOnly";
import { FactList, InsightCard, Intelligence } from "@/components/intelligence/FactList";
import { useLoad } from "@/components/issues/shared";
import { departmentsOf, figure, KpiItem, periodLabel, ratingChip, ratingLabels, Scorecard } from "@/components/kpis/shared";
import { TrendChart } from "@/components/kpis/TrendChart";
import { PageHeader } from "@/components/ui/PageHeader";
import { useDemoStore } from "@/state/demo-store";
import type { WorkspacePayload } from "@/state/shared-sync";

const same = (a: string | null | undefined, b: string) => (a ?? "").toLowerCase() === b.toLowerCase();

function Departments({ shared }: { shared: WorkspacePayload }) {
  const name = useSearchParams().get("name");
  const facts = useLoad<Intelligence>("/api/v1/intelligence"), kpis = useLoad<{ kpis: KpiItem[] }>("/api/v1/kpis"), cards = useLoad<{ scorecards: Scorecard[] }>("/api/v1/scorecards");
  const [person, setPerson] = useState("");
  const error = facts.error ?? kpis.error ?? cards.error;
  if (!facts.data || !kpis.data || !cards.data) return <LoadState error={error} retry={() => { void facts.reload(); void kpis.reload(); void cards.reload(); }} />;

  const list = kpis.data.kpis.filter((k) => k.active), open = facts.data.facts.filter((f) => f.kind !== "On target");
  const names = [...new Set([...departmentsOf(shared), ...list.map((k) => k.department), ...open.map((f) => f.department)].filter((d): d is string => Boolean(d)))].filter((d, i, all) => all.findIndex((x) => same(x, d)) === i).sort();

  if (!name)
    return (
      <div className="space-y-5">
        <PageHeader title="Departments" description="Each department's KPIs, scorecards and open problems, from records you can open." />
        {names.length ? (
          <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {names.map((d) => {
              const own = list.filter((k) => same(k.department, d)), count = (r: string) => own.filter((k) => k.now && !k.now.missing && k.now.rating === r).length, critical = open.filter((f) => same(f.department, d) && f.severity === "critical").length, missing = own.filter((k) => !k.now || k.now.missing).length;
              return (
                <li key={d}>
                  <Link href={`/departments?name=${encodeURIComponent(d)}`} className="card card-pad block h-full space-y-2 hover:border-[var(--accent)]">
                    <span className="block font-semibold">{d}</span>
                    <span className="flex flex-wrap gap-1.5">
                      {own.length ? <>{count("green") ? <span className="chip chip-good">{count("green")} on target</span> : null}{count("amber") ? <span className="chip chip-warn">{count("amber")} close</span> : null}{count("red") ? <span className="chip chip-critical">{count("red")} below the limit</span> : null}{missing ? <span className="chip">{missing} with no figure</span> : null}</> : <span className="chip">No KPIs set up</span>}
                    </span>
                    <span className="block text-xs text-[var(--ink-3)]">{critical} critical {critical === 1 ? "item" : "items"} open</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : <p className="card card-pad text-sm text-[var(--ink-3)]">No departments yet. An administrator can add them under Administration.</p>}
      </div>
    );

  const own = list.filter((k) => same(k.department, name)), all = open.filter((f) => same(f.department, name)), people = [...new Set(all.map((f) => f.owner).filter((o): o is string => Boolean(o)))].sort();
  const shown = all.filter((f) => !person || f.owner === person), insights = facts.data.insights.filter((i) => i.evidence.some((e) => same(e.department, name)));
  return (
    <div className="space-y-5">
      <Link href="/departments" className="btn btn-sm">All departments</Link>
      <PageHeader title={name} description="Add or change measures in the KPI library. They appear here automatically." actions={<Link href="/kpis" className="btn">KPI library</Link>} />
      {cards.data.scorecards.filter((c) => same(c.department, name) && !c.memberId).map((c) => <p key={c.id} className="card card-pad text-sm"><span className="font-semibold">{c.name}:</span> {c.score === null ? "not known, because it has no current figures" : `${Math.round(c.score)} out of 100`}. <span className="text-[var(--ink-3)]">Figures cover {Math.round(c.coverage)}% of its weight.</span></p>)}
      <section aria-label="KPIs">
        {own.length ? (
          <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {own.map((k) => {
              const [before, latest] = k.readings.slice(-2).length === 2 ? k.readings.slice(-2) : [null, k.readings.at(-1) ?? null], change = before && latest ? latest.value - before.value : null, better = change !== null && change !== 0 && change > 0 === (k.direction === "higher");
              return (
                <li key={k.id}>
                  <Link href={`/kpis?id=${k.id}`} className="card card-pad block h-full space-y-2 hover:border-[var(--accent)]">
                    <span className="flex flex-wrap items-center gap-1.5 text-sm font-semibold">{k.name} {k.now && !k.now.missing && k.now.rating ? <span className={ratingChip[k.now.rating]}>{ratingLabels[k.now.rating]}</span> : <span className="chip">No current figure</span>}</span>
                    <span className="block text-2xl font-semibold tabular-nums">{figure(latest?.value, k.unit)}</span>
                    <span className="block text-xs text-[var(--ink-3)]">Target {figure(k.target, k.unit)}{latest ? `. ${periodLabel(latest.period, k.frequency)}` : ""}{before && change !== null ? `. ${change === 0 ? "No change" : `${better ? "Better" : "Worse"} by ${figure(Math.round(Math.abs(change) * 100) / 100, k.unit)}`} since ${periodLabel(before.period, k.frequency)}` : ""}</span>
                    <TrendChart readings={k.readings} frequency={k.frequency} small />
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : <p className="card card-pad text-sm text-[var(--ink-3)]">No KPIs for this department yet. The KPI library has starter definitions.</p>}
      </section>
      {insights.map((i) => <InsightCard key={i.id} insight={i} />)}
      <section className="card card-pad space-y-3" aria-label="Open items">
        <div className="flex flex-wrap items-end justify-between gap-3"><h3 className="font-semibold">Open items ({shown.length})</h3>{people.length > 1 ? <SelectField label="Person" value={person} onChange={(e) => setPerson(e.target.value)}><option value="">Everyone</option>{people.map((p) => <option key={p}>{p}</option>)}</SelectField> : null}</div>
        <FactList facts={shown} limit={12} empty="Nothing open in the records you can see." />
      </section>
    </div>
  );
}

export default function DepartmentsPage() {
  const { shared } = useDemoStore();
  if (!shared) return <BrowserOnly title="Departments">Department dashboards are for shared workspaces.</BrowserOnly>;
  return <Suspense fallback={null}><Departments shared={shared} /></Suspense>;
}
