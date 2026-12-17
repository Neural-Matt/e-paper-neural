"use client";

import { Suspense, useMemo } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { AlertTriangle, ChevronRight, Plus } from "lucide-react";
import { PipelineStageChart, HorizontalBarChart } from "@/components/charts/Charts";
import { RecordEditor } from "@/components/data/RecordEditor";
import { RecordTable } from "@/components/data/RecordTable";
import { ChartCard } from "@/components/ui/ChartCard";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatTile } from "@/components/ui/StatTile";
import { useToast } from "@/components/ui/Toast";
import { Opportunity } from "@/data/types";
import { isPastDate, daysFromNow } from "@/lib/date";
import { formatMoney, pipelineSummary } from "@/lib/metrics";
import { normalizeRecord } from "@/lib/schemas";
import { useDemoStore } from "@/state/demo-store";

const openStages: Opportunity["stage"][] = ["Lead", "Qualified", "Discovery", "Proposal", "Commercial Review", "Negotiation"];
const defaultProbability: Partial<Record<Opportunity["stage"], number>> = { Lead: 10, Qualified: 20, Discovery: 35, Proposal: 50, "Commercial Review": 70, Negotiation: 85, Won: 100, Lost: 0 };

export default function CommercialPage() {
  return (
    <Suspense fallback={null}>
      <CommercialContent />
    </Suspense>
  );
}

function CommercialContent() {
  const { data, upsertRecord } = useDemoStore();
  const { pushToast } = useToast();
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const view = searchParams.get("view") === "board" ? "board" : "table";
  const selectedId = searchParams.get("opportunity");
  const selected = data.opportunities.find((o) => o.id === selectedId) ?? null;

  const setParam = (key: string, value?: string) => {
    const params = new URLSearchParams(searchParams.toString());
    if (value) params.set(key, value);
    else params.delete(key);
    const q = params.toString();
    router.replace(q ? `${pathname}?${q}` : pathname, { scroll: false });
  };

  const summary = useMemo(() => pipelineSummary(data), [data]);
  const attention = summary.open
    .map((o) => {
      const reasons: string[] = [];
      if (isPastDate(o.expectedCloseDate)) reasons.push("past expected close");
      if (o.daysInStage > 10) reasons.push(`${o.daysInStage} days in ${o.stage}`);
      if (!o.nextAction) reasons.push("no next action");
      if (o.atRisk) reasons.push("flagged at risk");
      return { o, reasons };
    })
    .filter((x) => x.reasons.length)
    .sort((a, b) => b.o.value - a.o.value);

  const stageData = openStages.map((stage) => ({ stage, value: summary.open.filter((o) => o.stage === stage).reduce((s, o) => s + o.value, 0) }));
  const sectorData = Object.entries(summary.open.reduce<Record<string, number>>((acc, o) => ({ ...acc, [o.sector || "Other"]: (acc[o.sector || "Other"] ?? 0) + o.value }), {})).map(([name, value]) => ({ name, value }));
  const avgDays = summary.open.length ? Math.round(summary.open.reduce((s, o) => s + o.daysInStage, 0) / summary.open.length) : 0;

  const advance = (o: Opportunity) => {
    const idx = openStages.indexOf(o.stage);
    const next: Opportunity["stage"] = idx >= 0 && idx < openStages.length - 1 ? openStages[idx + 1] : "Won";
    const updated = normalizeRecord("opportunities", { ...o, stage: next, probability: Math.max(o.probability, defaultProbability[next] ?? o.probability) }, o as never);
    upsertRecord("opportunities", updated as never);
    pushToast(`${o.account} moved to ${next}`, { action: { label: "Undo", onClick: () => upsertRecord("opportunities", o) } });
  };

  const pushCloseDate = (o: Opportunity) => {
    const date = daysFromNow(14);
    upsertRecord("opportunities", normalizeRecord("opportunities", { ...o, expectedCloseDate: date }, o as never) as never);
    pushToast(`${o.account} close date moved to ${date}`, { action: { label: "Undo", onClick: () => upsertRecord("opportunities", o) } });
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Commercial pipeline"
        description="What's moving, what's stuck, and what will close."
        actions={
          <>
            <div className="seg">
              <button data-active={view === "table"} onClick={() => setParam("view")}>
                Table
              </button>
              <button data-active={view === "board"} onClick={() => setParam("view", "board")}>
                Board
              </button>
            </div>
            <button className="btn btn-primary" onClick={() => setParam("opportunity", "new")}>
              <Plus className="h-4 w-4" /> New deal
            </button>
          </>
        }
      />

      <section className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatTile label="Open pipeline" value={formatMoney(summary.total)} context={`${summary.open.length} open deals`} />
        <StatTile label="Weighted forecast" value={formatMoney(summary.weighted)} context="Value × probability" />
        <StatTile label="Deals needing attention" value={attention.length} tone={attention.length ? "warning" : "positive"} delta={attention.length ? formatMoney(attention.reduce((s, x) => s + x.o.value, 0)) : "none"} context="Stalled, slipping or no next step" />
        <StatTile label="Avg days in stage" value={avgDays} context="Lower is healthier" />
      </section>

      {attention.length ? (
        <section className="card">
          <div className="border-b border-[var(--line)] px-5 py-3.5">
            <h3 className="flex items-center gap-1.5 text-sm font-semibold">
              <AlertTriangle className="h-3.5 w-3.5 text-[var(--warn-ink)]" /> Deals needing attention
            </h3>
          </div>
          <ul>
            {attention.map(({ o, reasons }) => (
              <li key={o.id} className="flex flex-wrap items-center gap-3 border-b border-[var(--line)] px-5 py-3 last:border-0">
                <button className="min-w-0 flex-1 text-left" onClick={() => setParam("opportunity", o.id)}>
                  <p className="text-sm font-medium text-[var(--ink-1)]">
                    {o.account} <span className="font-normal text-[var(--ink-3)]">· {formatMoney(o.value)} · {o.stage}</span>
                  </p>
                  <p className="text-xs text-[var(--warn-ink)]">{reasons.join(" · ")}</p>
                </button>
                <div className="flex gap-1.5">
                  <button className="btn btn-sm" onClick={() => advance(o)}>
                    Advance stage <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                  {isPastDate(o.expectedCloseDate) ? (
                    <button className="btn btn-sm" onClick={() => pushCloseDate(o)}>
                      Reforecast +14d
                    </button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="grid gap-5 xl:grid-cols-2">
        <ChartCard title="Pipeline by stage" subtitle="Open value at each stage">
          <PipelineStageChart data={stageData} />
        </ChartCard>
        <ChartCard title="Pipeline by sector" subtitle="Open value, ranked">
          <HorizontalBarChart data={sectorData} valueFormat="money" />
        </ChartCard>
      </section>

      {view === "table" ? (
        <RecordTable collection="opportunities" title="All deals" description="Click a row to edit. Changing the stage resets days-in-stage automatically." />
      ) : (
        <section className="grid gap-3 md:grid-cols-3 xl:grid-cols-6">
          {openStages.map((stage) => {
            const deals = summary.open.filter((o) => o.stage === stage);
            return (
              <article key={stage} className="rounded-2xl bg-[#eceef2] p-2.5">
                <div className="mb-2 flex items-baseline justify-between px-1">
                  <h3 className="text-xs font-semibold text-[var(--ink-1)]">{stage}</h3>
                  <span className="text-[11px] text-[var(--ink-3)]">{formatMoney(deals.reduce((s, o) => s + o.value, 0))}</span>
                </div>
                <div className="space-y-2">
                  {deals.map((o) => (
                    <div key={o.id} className="card p-3">
                      <button className="text-left text-sm font-medium hover:underline" onClick={() => setParam("opportunity", o.id)}>
                        {o.account}
                      </button>
                      <p className="text-xs text-[var(--ink-3)]">
                        {formatMoney(o.value)} · {o.probability}% · {o.daysInStage}d
                      </p>
                      <button className="btn btn-ghost btn-sm mt-1.5 w-full" onClick={() => advance(o)}>
                        Advance <ChevronRight className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                  {deals.length === 0 ? <p className="px-1 py-3 text-center text-xs text-[var(--ink-3)]">Empty</p> : null}
                </div>
              </article>
            );
          })}
        </section>
      )}

      <RecordEditor target={selectedId ? { collection: "opportunities", record: (selected as never) ?? null } : null} onClose={() => setParam("opportunity")} />
    </div>
  );
}
