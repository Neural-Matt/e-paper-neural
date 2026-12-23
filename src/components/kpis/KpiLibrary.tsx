"use client";

import Link from "next/link";
import { useState } from "react";
import { Latest } from "./KpiDetail";
import { figure, KpiItem } from "./shared";
import { TrendChart } from "./TrendChart";

export function KpiLibrary({ kpis }: { kpis: KpiItem[] }) {
  const [search, setSearch] = useState("");
  const words = search.trim().toLowerCase();
  const shown = kpis.filter((k) => !words || `${k.name} ${k.department ?? ""} ${k.owner ?? ""}`.toLowerCase().includes(words));
  const groups = [...new Set(shown.map((k) => k.department ?? "Company-wide"))];
  if (!kpis.length) return <p className="card card-pad text-sm text-[var(--ink-3)]">No KPIs yet, or none that you can see.</p>;
  return (
    <div className="space-y-5">
      <input type="search" className="input max-w-md" aria-label="Search KPIs" placeholder="Search by name, department or owner" value={search} onChange={(e) => setSearch(e.target.value)} />
      {!shown.length ? <p className="text-sm text-[var(--ink-3)]">Nothing matches your search.</p> : null}
      {groups.map((group) => (
        <section key={group} className="space-y-2">
          <h3 className="kicker">{group}</h3>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {shown.filter((k) => (k.department ?? "Company-wide") === group).map((k) => (
              <article key={k.id} className="card card-pad min-w-0 space-y-2">
                <h4 className="break-words font-semibold"><Link href={`/kpis?id=${encodeURIComponent(k.id)}`} className="hover:underline">{k.name}</Link></h4>
                <Latest kpi={k} />
                <p className="text-xs text-[var(--ink-3)]">Target {figure(k.target, k.unit)} · {k.owner ?? "No owner"}</p>
                <TrendChart small readings={k.readings} frequency={k.frequency} />
              </article>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
