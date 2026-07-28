"use client";

import { useMemo, useState } from "react";
import { PageHeader } from "@/components/ui/PageHeader";
import { FilterBar } from "@/components/ui/FilterBar";
import { useDemoStore } from "@/state/demo-store";

const regions = ["All Regions", "Lusaka", "Copperbelt", "Southern", "Northern"];
const departments = ["All Departments", "Call Centre", "Back Office", "Trade & Field", "Customer Experience", "Project Delivery"];

export default function OperationsPage() {
  const { data, rankedSignals } = useDemoStore();
  const [region, setRegion] = useState(regions[0]);
  const [department, setDepartment] = useState(departments[0]);

  const contextLabel = useMemo(() => {
    return `${region} • ${department}`;
  }, [region, department]);

  const operationalSignals = rankedSignals.filter((signal) => signal.department === "Operations" || signal.category === "Operations" || signal.category === "KPI").slice(0, 4);

  return (
    <div className="space-y-6">
      <PageHeader title="Operations Intelligence" description="Performance telemetry across service operations, field execution and delivery quality." />

      <FilterBar>
        <div className="grid gap-3 md:grid-cols-2">
          <select aria-label="Region filter" value={region} onChange={(event) => setRegion(event.target.value)} className="rounded-xl border border-slate-300 px-3 py-2 text-sm">
            {regions.map((item) => <option key={item}>{item}</option>)}
          </select>
          <select aria-label="Department filter" value={department} onChange={(event) => setDepartment(event.target.value)} className="rounded-xl border border-slate-300 px-3 py-2 text-sm">
            {departments.map((item) => <option key={item}>{item}</option>)}
          </select>
        </div>
        <p className="mt-2 text-xs text-slate-500">Current lens: {contextLabel}</p>
      </FilterBar>

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {data.operationMetrics.map((metric) => (
          <article key={metric.id} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <p className="text-xs uppercase tracking-wide text-slate-500">{metric.label}</p>
            <p className="mt-2 text-2xl font-semibold text-slate-900">{metric.value}</p>
            <p className="mt-2 text-xs text-slate-500">Updated from live operational trackers (demo snapshot).</p>
          </article>
        ))}
      </section>

      <section className="grid gap-4 lg:grid-cols-2">
        <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="font-serif text-2xl text-slate-900">Operational Signals</h2>
          <ul className="mt-4 space-y-2 text-sm text-slate-700">
            {operationalSignals.map((signal) => (
              <li key={signal.id} className="rounded-xl bg-slate-50 p-3">{signal.title}</li>
            ))}
          </ul>
        </article>
        <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="font-serif text-2xl text-slate-900">Executive Watchlist</h2>
          <ul className="mt-4 space-y-2 text-sm text-slate-700">
            <li className="rounded-xl border border-red-200 bg-red-50 p-3 text-red-900">Open escalations remain high in call-centre and network handoff operations.</li>
            <li className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-amber-900">Quality score requires intervention to hit monthly board threshold.</li>
            <li className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-amber-900">Backlog burn-down pace is below the expected weekly run-rate.</li>
          </ul>
        </article>
      </section>
    </div>
  );
}
