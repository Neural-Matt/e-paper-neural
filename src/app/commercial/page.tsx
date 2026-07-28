"use client";

import { Suspense, useMemo } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Opportunity } from "@/data/types";
import { PageHeader } from "@/components/ui/PageHeader";
import { ResponsiveTable, TableColumn } from "@/components/ui/ResponsiveTable";
import { ChartCard } from "@/components/ui/ChartCard";
import { PipelineStageChart } from "@/components/charts/Charts";
import { formatFullKwacha } from "@/lib/utils";
import { Drawer } from "@/components/ui/Drawer";
import { useDemoStore } from "@/state/demo-store";

const stages: Opportunity["stage"][] = ["Lead", "Qualified", "Discovery", "Proposal", "Commercial Review", "Negotiation", "Won", "Lost"];

export default function CommercialPage() {
  return (
    <Suspense fallback={<div className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-600">Loading commercial context...</div>}>
      <CommercialContent />
    </Suspense>
  );
}

function CommercialContent() {
  const { data } = useDemoStore();
  const opportunities = data.opportunities;
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const view = searchParams.get("view") === "kanban" ? "kanban" : "table";
  const stageFilter = searchParams.get("stage") ?? "All";
  const selectedOpportunityId = searchParams.get("opportunity");

  const updateParam = (key: string, value: string) => {
    const params = new URLSearchParams(searchParams.toString());
    if (!value || value === "All" || (key === "view" && value === "table")) {
      params.delete(key);
    } else {
      params.set(key, value);
    }
    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  };

  const summary = useMemo(() => {
    const target =
      stageFilter === "All" ? opportunities : opportunities.filter((item) => item.stage === stageFilter);
    const total = target.reduce((sum, item) => sum + item.value, 0);
    const weighted = target.reduce((sum, item) => sum + item.value * (item.probability / 100), 0);
    const atRisk = target.filter((item) => item.atRisk).length;
    const avgDays = target.length > 0 ? Math.round(target.reduce((sum, item) => sum + item.daysInStage, 0) / target.length) : 0;
    return { total, weighted, atRisk, avgDays };
  }, [opportunities, stageFilter]);

  const filteredOpportunities =
    stageFilter === "All" ? opportunities : opportunities.filter((item) => item.stage === stageFilter);
  const selectedOpportunity = filteredOpportunities.find((item) => item.id === selectedOpportunityId) ?? opportunities.find((item) => item.id === selectedOpportunityId) ?? null;

  const stageData = stages
    .filter((stage) => !["Won", "Lost"].includes(stage))
    .map((stage) => ({
      stage,
      value: filteredOpportunities.filter((item) => item.stage === stage).reduce((sum, item) => sum + item.value, 0),
    }));

  const sectorData = Object.entries(
    filteredOpportunities.reduce<Record<string, number>>((acc, item) => {
      acc[item.sector] = (acc[item.sector] ?? 0) + item.value;
      return acc;
    }, {}),
  ).map(([stage, value]) => ({ stage, value }));

  const columns: TableColumn<Opportunity>[] = [
    {
      key: "account",
      label: "Account",
      render: (value, row) => (
        <button className="text-left font-semibold text-slate-900 underline" onClick={() => updateParam("opportunity", row.id)}>
          {String(value)}
        </button>
      ),
    },
    { key: "sector", label: "Sector" },
    { key: "stage", label: "Stage" },
    { key: "value", label: "Value", render: (value) => formatFullKwacha(Number(value)) },
    { key: "probability", label: "Probability", render: (value) => `${value}%` },
    { key: "owner", label: "Owner" },
    { key: "daysInStage", label: "Days in stage" },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Commercial Pipeline"
        description="Pipeline visibility from lead to close with risk and velocity indicators."
        actions={<button className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm" onClick={() => updateParam("view", view === "table" ? "kanban" : "table")}>{view === "table" ? "Kanban view" : "Table view"}</button>}
      />

      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="grid gap-3 md:grid-cols-3">
          <select
            aria-label="Opportunity stage filter"
            value={stageFilter}
            onChange={(event) => updateParam("stage", event.target.value)}
            className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
          >
            <option>All</option>
            {stages.map((stage) => (
              <option key={stage}>{stage}</option>
            ))}
          </select>
          <button className="rounded-xl border border-slate-300 px-3 py-2 text-sm" onClick={() => updateParam("stage", "All")}>
            Clear stage filter
          </button>
          <p className="self-center text-xs text-slate-500">URL synced filter for shareable pipeline context.</p>
        </div>
      </section>

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <article className="rounded-2xl border border-slate-200 bg-white p-4"><p className="text-xs uppercase tracking-wide text-slate-500">Total Pipeline</p><p className="mt-2 text-2xl font-semibold">{formatFullKwacha(summary.total)}</p></article>
        <article className="rounded-2xl border border-slate-200 bg-white p-4"><p className="text-xs uppercase tracking-wide text-slate-500">Weighted Pipeline</p><p className="mt-2 text-2xl font-semibold">{formatFullKwacha(summary.weighted)}</p></article>
        <article className="rounded-2xl border border-slate-200 bg-white p-4"><p className="text-xs uppercase tracking-wide text-slate-500">Opportunities at Risk</p><p className="mt-2 text-2xl font-semibold text-red-700">{summary.atRisk}</p></article>
        <article className="rounded-2xl border border-slate-200 bg-white p-4"><p className="text-xs uppercase tracking-wide text-slate-500">Average Days in Stage</p><p className="mt-2 text-2xl font-semibold">{summary.avgDays}</p></article>
        <article className="rounded-2xl border border-slate-200 bg-white p-4"><p className="text-xs uppercase tracking-wide text-slate-500">Expected Revenue</p><p className="mt-2 text-2xl font-semibold text-emerald-700">{formatFullKwacha(summary.weighted)}</p></article>
      </section>

      <section className="grid gap-4 xl:grid-cols-2">
        <ChartCard title="Pipeline by Stage">
          <PipelineStageChart data={stageData} />
        </ChartCard>
        <ChartCard title="Pipeline by Client Sector">
          <PipelineStageChart data={sectorData} />
        </ChartCard>
      </section>

      {view === "table" ? (
        <ResponsiveTable columns={columns} data={filteredOpportunities} />
      ) : (
        <section className="grid gap-4 lg:grid-cols-4">
          {stages.filter((stage) => !["Won", "Lost"].includes(stage)).map((stage) => (
            <article key={stage} className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
              <h3 className="mb-3 text-sm font-semibold text-slate-900">{stage}</h3>
              <div className="space-y-2">
                {filteredOpportunities.filter((item) => item.stage === stage).map((item) => (
                  <div key={item.id} className="rounded-xl bg-slate-50 p-3 text-sm">
                    <button className="font-semibold text-slate-900 underline" onClick={() => updateParam("opportunity", item.id)}>{item.account}</button>
                    <p className="text-slate-600">{formatFullKwacha(item.value)}</p>
                    <p className="text-xs text-slate-500">{item.owner} • {item.daysInStage} days</p>
                  </div>
                ))}
              </div>
            </article>
          ))}
        </section>
      )}

      <Drawer open={Boolean(selectedOpportunity)} onClose={() => updateParam("opportunity", "")} title={selectedOpportunity?.account ?? "Opportunity detail"}>
        {selectedOpportunity ? (
          <div className="space-y-3 text-sm text-slate-700">
            <p><span className="font-semibold text-slate-900">Stage:</span> {selectedOpportunity.stage}</p>
            <p><span className="font-semibold text-slate-900">Value:</span> {formatFullKwacha(selectedOpportunity.value)}</p>
            <p><span className="font-semibold text-slate-900">Probability:</span> {selectedOpportunity.probability}%</p>
            <p><span className="font-semibold text-slate-900">Owner:</span> {selectedOpportunity.owner}</p>
            <p><span className="font-semibold text-slate-900">Days in stage:</span> {selectedOpportunity.daysInStage}</p>
            <p><span className="font-semibold text-slate-900">Expected close:</span> {selectedOpportunity.expectedCloseDate ?? "Not set"}</p>
            <p><span className="font-semibold text-slate-900">Next action:</span> {selectedOpportunity.nextAction || "No next action"}</p>
          </div>
        ) : null}
      </Drawer>
    </div>
  );
}
