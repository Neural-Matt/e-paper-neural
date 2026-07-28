"use client";

import Link from "next/link";
import { Suspense, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { AlertCircle, ArrowRight, ShieldAlert, Sparkles } from "lucide-react";
import { ChartCard } from "@/components/ui/ChartCard";
import {
  ActionsDepartmentChart,
  KpiTrendChart,
  PipelineStageChart,
  ProjectsStatusChart,
  RevenueTargetChart,
} from "@/components/charts/Charts";
import { ConfidenceBadge } from "@/components/ui/ConfidenceBadge";
import { SourceCitation } from "@/components/ui/SourceCitation";
import { ExecutiveActionCard } from "@/components/ui/ExecutiveActionCard";
import { HealthBadge } from "@/components/ui/HealthBadge";
import { Modal } from "@/components/ui/Modal";
import { MetricCard } from "@/components/ui/MetricCard";
import { useDemoStore } from "@/state/demo-store";
import { useUiPreferences } from "@/state/ui-preferences";
import { todayLabel } from "@/lib/utils";

export default function ExecutiveHomePage() {
  return (
    <Suspense fallback={<div className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-600">Loading executive briefing...</div>}>
      <ExecutiveHomeContent />
    </Suspense>
  );
}

function ExecutiveHomeContent() {
  const { data, storyPack, rankedSignals } = useDemoStore();
  const { presentationMode } = useUiPreferences();
  const searchParams = useSearchParams();
  const [selectedSignalId, setSelectedSignalId] = useState<string | null>(null);

  const overall = 72;
  const selectedFromQuery = searchParams.get("story");
  const activeSignalId = selectedSignalId ?? selectedFromQuery;
  const selectedSignal = rankedSignals.find((signal) => signal.id === activeSignalId) ?? null;

  const dynamicKpis = useMemo(() => {
    const totalPipeline = data.opportunities.reduce((sum, opportunity) => sum + opportunity.value, 0);
    const projectsOnTrack = data.projects.filter((project) => project.status === "On Track").length;
    const overdueActions = data.actions.filter((action) => action.status === "Overdue" || action.status === "Blocked").length;
    const criticalRisks = storyPack.criticalRisks.length;
    const monthlyRevenueAttainment = data.kpis.find((kpi) => kpi.label === "Monthly Revenue Attainment")?.value ?? "83%";
    const clientSla = data.kpis.find((kpi) => kpi.label === "Client SLA Performance")?.value ?? "91%";

    return [
      { ...data.kpis[0], value: `K${(totalPipeline / 1000000).toFixed(1)}M` },
      { ...data.kpis[1], value: `${projectsOnTrack} of ${data.projects.length}` },
      { ...data.kpis[2], value: String(overdueActions) },
      { ...data.kpis[3], value: String(criticalRisks) },
      { ...data.kpis[4], value: monthlyRevenueAttainment },
      { ...data.kpis[5], value: clientSla },
    ];
  }, [data.actions, data.kpis, data.opportunities, data.projects, storyPack.criticalRisks.length]);

  const projectsByStatus = ["On Track", "At Risk", "Delayed", "Completed"].map((status) => ({
    name: status,
    value: data.projects.filter((project) => project.status === status).length,
  }));

  const actionsByDepartment = Object.entries(
    data.actions.reduce<Record<string, number>>((acc, action) => {
      acc[action.department] = (acc[action.department] ?? 0) + 1;
      return acc;
    }, {}),
  ).map(([name, value]) => ({ name, value }));

  const pipelineByStage = ["Lead", "Qualified", "Discovery", "Proposal", "Commercial Review", "Negotiation"].map((stage) => ({
    stage,
    value: data.opportunities.filter((opportunity) => opportunity.stage === stage).reduce((sum, opportunity) => sum + opportunity.value, 0),
  }));

  return (
    <div className={presentationMode ? "space-y-8" : "space-y-6"}>
      <section className="rounded-3xl border border-slate-200 bg-gradient-to-br from-[#fffef8] via-[#f7f4eb] to-[#ece8dc] p-6 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-xs uppercase tracking-[0.14em] text-slate-500">Executive Morning Brief</p>
          <span className="demo-chip">Demonstration data</span>
        </div>
        <h2 className={`mt-2 font-serif text-slate-900 ${presentationMode ? "text-5xl" : "text-4xl"}`}>Good morning, Tanaka</h2>
        <p className="mt-2 text-slate-700">{todayLabel()} | Here is what changed across {data.organisationName}.</p>
      </section>

      <section id="company-health" className="grid gap-4 lg:grid-cols-5">
        <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-2">
          <p className="text-xs uppercase tracking-[0.12em] text-slate-500">Company Health Summary</p>
          <div className="mt-3 flex items-center gap-3">
            <ShieldAlert className="h-6 w-6 text-amber-700" />
            <p className="text-2xl font-semibold text-slate-900">Requires Attention</p>
          </div>
          <p className="mt-3 text-sm text-slate-600">Overall health score: {overall}/100</p>
          <div className="mt-3 h-3 overflow-hidden rounded-full bg-slate-200">
            <div className="h-full bg-amber-600" style={{ width: `${overall}%` }} />
          </div>
          <p className="mt-2 text-xs text-slate-500">Weighted average of finance, commercial, operations and projects.</p>
          <div className="mt-4 grid gap-2 sm:grid-cols-2">
            {data.healthDimensions.map((item) => (
              <button key={item.label} className="rounded-xl bg-slate-50 p-3 text-left hover:bg-slate-100">
                <p className="text-sm text-slate-600">{item.label}</p>
                <div className="mt-1 flex items-center justify-between">
                  <p className="font-semibold text-slate-900">{item.score}</p>
                  <HealthBadge score={item.score} />
                </div>
              </button>
            ))}
          </div>
        </article>
        <div className="grid gap-4 sm:grid-cols-2 lg:col-span-3 lg:grid-cols-2 xl:grid-cols-3">
          {dynamicKpis.map((kpi) => (
            <Link key={kpi.id} href={`/?kpi=${kpi.id}#kpi-trend`} className="block">
              <MetricCard kpi={kpi} />
            </Link>
          ))}
        </div>
      </section>

      <section className="grid gap-4 lg:grid-cols-3">
        <article id="lead-story" className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm lg:col-span-2">
          <p className="text-xs uppercase tracking-[0.12em] text-slate-500">Lead Story</p>
          <h3 className="mt-2 font-serif text-3xl text-slate-900">{storyPack.leadStory?.title ?? "No lead story"}</h3>
          <p className="mt-3 text-slate-700">{storyPack.leadStory?.description}</p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl bg-slate-50 p-3 text-sm text-slate-700">
              <p className="font-semibold text-slate-900">Why it matters</p>
              <p className="mt-1">{storyPack.leadStory?.whyItMatters}</p>
            </div>
            <div className="rounded-xl bg-slate-50 p-3 text-sm text-slate-700">
              <p className="font-semibold text-slate-900">Recommended action</p>
              <p className="mt-1">{storyPack.leadStory?.recommendedAction}</p>
            </div>
          </div>
          {storyPack.leadStory ? (
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <ConfidenceBadge confidence={storyPack.leadStory.confidenceScore} />
              <SourceCitation sources={[storyPack.leadStory.source]} />
            </div>
          ) : null}
          {storyPack.leadStory ? (
            <div className="mt-5 flex flex-wrap gap-2">
              <button onClick={() => setSelectedSignalId(storyPack.leadStory?.id ?? null)} className="inline-flex items-center gap-2 rounded-xl bg-[#1e2a44] px-4 py-2 text-sm font-semibold text-white">
                Open full story <ArrowRight className="h-4 w-4" />
              </button>
              <Link
                href={`/action-centre?story=${encodeURIComponent(storyPack.leadStory.title)}&ownerPrefill=${encodeURIComponent(storyPack.leadStory.owner)}&recommendedAction=${encodeURIComponent(storyPack.leadStory.recommendedAction)}&relatedRecordId=${encodeURIComponent(storyPack.leadStory.relatedRecordId)}`}
                className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-800"
              >
                Create executive action
              </Link>
            </div>
          ) : null}
        </article>

        <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-3 flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-amber-700" />
            <p className="text-xs uppercase tracking-[0.12em] text-slate-500">Top Stories</p>
          </div>
          <ol className="space-y-3">
            {storyPack.topFiveStories.map((story, idx) => (
              <li key={story.id} className="rounded-xl bg-slate-50 p-3">
                <p className="text-xs text-slate-500">#{idx + 1} • {story.category} • {story.severity}</p>
                <button onClick={() => setSelectedSignalId(story.id)} className="mt-1 text-left text-sm font-semibold text-slate-900 underline">
                  {story.title}
                </button>
                <p className="mt-1 text-xs text-slate-600">Owner: {story.owner}</p>
              </li>
            ))}
          </ol>
        </article>
      </section>

      <section id="decisions-required" className="grid gap-4 lg:grid-cols-2">
        <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-4 flex items-center gap-2">
            <AlertCircle className="h-4 w-4 text-amber-700" />
            <h3 className="text-base font-semibold text-slate-900">Decisions Required</h3>
          </div>
          <div className="space-y-3">
            {storyPack.decisionsRequired.map((decision) => (
              <ExecutiveActionCard key={decision.id} decision={decision} />
            ))}
          </div>
        </article>

        <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h3 className="text-base font-semibold text-slate-900">Wins and Momentum</h3>
          <ul className="mt-4 space-y-2">
            {storyPack.wins.map((item) => (
              <li key={item.id} className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900">
                {item.title}
              </li>
            ))}
          </ul>
        </article>
      </section>

      <section className="grid gap-4 xl:grid-cols-2">
        <ChartCard title="Revenue Target vs Actual" subtitle="Monthly trend against planned run-rate">
          <RevenueTargetChart data={data.charts.revenueVsTarget as Array<{ month: string; target: number; actual: number }>} />
        </ChartCard>
        <ChartCard title="Projects by Health Status" subtitle="Portfolio distribution">
          <ProjectsStatusChart data={projectsByStatus} />
        </ChartCard>
        <ChartCard title="Actions by Department" subtitle="Current action load">
          <ActionsDepartmentChart data={actionsByDepartment} />
        </ChartCard>
        <ChartCard title="Opportunity Pipeline by Stage" subtitle="Commercial value across stages">
          <PipelineStageChart data={pipelineByStage} />
        </ChartCard>
      </section>

      <section id="kpi-trend">
        <ChartCard title="KPI Trend Over Six Months" subtitle="Four health dimensions over time">
          <KpiTrendChart data={data.charts.kpiTrend as Array<{ month: string; financial: number; commercial: number; operations: number; projects: number }>} />
        </ChartCard>
      </section>

      <Modal open={Boolean(selectedSignal)} title={selectedSignal?.title ?? "Story evidence"} onClose={() => setSelectedSignalId(null)}>
        {selectedSignal ? (
          <div className="space-y-3 text-sm text-slate-700">
            <p>{selectedSignal.description}</p>
            <p><span className="font-semibold text-slate-900">Why it matters:</span> {selectedSignal.whyItMatters}</p>
            <p><span className="font-semibold text-slate-900">Owner:</span> {selectedSignal.owner}</p>
            <p><span className="font-semibold text-slate-900">Department:</span> {selectedSignal.department}</p>
            <p><span className="font-semibold text-slate-900">Source:</span> {selectedSignal.source}</p>
            <div className="rounded-xl bg-slate-100 p-3">
              <p className="font-semibold text-slate-900">Evidence</p>
              <ul className="mt-2 space-y-1">
                {selectedSignal.evidence.map((item) => (
                  <li key={item} className="text-xs text-slate-700">• {item}</li>
                ))}
              </ul>
            </div>
            {selectedSignal.staleDataWarning ? (
              <p className="rounded-lg bg-amber-100 px-2 py-1 text-xs text-amber-900">This story is partially based on stale data.</p>
            ) : null}
            <p className="rounded-xl bg-slate-100 p-2 text-xs text-slate-600">Ranking rationale: {selectedSignal.rankExplanation}</p>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
