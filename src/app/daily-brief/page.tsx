"use client";

import { useMemo, useState } from "react";
import { CheckCheck, Download, RefreshCw, Share2 } from "lucide-react";
import { PageHeader } from "@/components/ui/PageHeader";
import { useToast } from "@/components/ui/Toast";
import { formatDate } from "@/lib/utils";
import { useDemoStore } from "@/state/demo-store";
import { useUiPreferences } from "@/state/ui-preferences";

const sectionMap: Record<string, string> = {
  Finance: "Finance",
  Commercial: "Commercial",
  Projects: "Projects",
  KPI: "Operations",
  Tasks: "People and Commitments",
  Operations: "Operations",
  "Data Quality": "People and Commitments",
};

const sections = [
  "Lead Story",
  "Finance",
  "Commercial",
  "Operations",
  "Projects",
  "People and Commitments",
  "Executive Decisions",
];

export default function DailyBriefPage() {
  const { pushToast } = useToast();
  const { data, storyPack, rankedSignals, lastGeneratedAt, refreshSignals } = useDemoStore();
  const { presentationMode } = useUiPreferences();
  const [isRefreshing, setIsRefreshing] = useState(false);

  const grouped = useMemo(() => {
    const buckets = new Map<string, typeof rankedSignals>();
    for (const section of sections) {
      buckets.set(section, []);
    }
    rankedSignals.forEach((signal) => {
      const section = sectionMap[signal.category] ?? "Operations";
      buckets.set(section, [...(buckets.get(section) ?? []), signal]);
    });
    return buckets;
  }, [rankedSignals]);

  return (
    <div className={presentationMode ? "space-y-8" : "space-y-6"}>
      <PageHeader
        title="The Executive Edition"
        description="Know what changed. Decide what happens next."
        actions={
          <>
            {!presentationMode ? (
              <button className="no-print rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm" onClick={() => pushToast("PDF export is prepared in this demo version") }>
                <Download className="mr-1 inline h-4 w-4" /> Download PDF
              </button>
            ) : null}
            {!presentationMode ? (
              <button className="no-print rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm" onClick={() => pushToast("Briefing share link generated") }>
                <Share2 className="mr-1 inline h-4 w-4" /> Share briefing
              </button>
            ) : null}
            <button
              className="no-print rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
              disabled={isRefreshing}
              onClick={() => {
                setIsRefreshing(true);
                setTimeout(() => {
                  refreshSignals();
                  setIsRefreshing(false);
                  pushToast("Executive edition regenerated from current demo data");
                }, 800);
              }}
            >
              <RefreshCw className={`mr-1 inline h-4 w-4 ${isRefreshing ? "animate-spin" : ""}`} />
              {isRefreshing ? "Refreshing..." : "Refresh edition"}
            </button>
            {!presentationMode ? (
              <button className="no-print rounded-xl bg-[#1e2a44] px-3 py-2 text-sm text-white" onClick={() => pushToast("All generated stories marked as reviewed") }>
                <CheckCheck className="mr-1 inline h-4 w-4" /> Mark all as reviewed
              </button>
            ) : null}
          </>
        }
      />

      <section className="rounded-2xl border border-slate-200 bg-gradient-to-br from-[#f9f6ed] to-[#ece7da] p-6 shadow-sm">
        <div className="mb-3 flex items-center gap-2">
          <span className="demo-chip">Demonstration data</span>
          <span className="editorial-meta">Auto-generated edition</span>
        </div>
        <div className="grid gap-3 md:grid-cols-6">
          <div>
            <p className="text-xs uppercase tracking-[0.12em] text-slate-500">Edition Date</p>
            <p className={`font-serif text-slate-900 ${presentationMode ? "text-2xl" : "text-xl"}`}>{formatDate(new Date().toISOString())}</p>
          </div>
          <div>
            <p className="text-xs uppercase tracking-[0.12em] text-slate-500">Company</p>
            <p className="font-semibold text-slate-900">{data.organisationName}</p>
          </div>
          <div>
            <p className="text-xs uppercase tracking-[0.12em] text-slate-500">Reading Time</p>
            <p className="font-semibold text-slate-900">8 minutes</p>
          </div>
          <div>
            <p className="text-xs uppercase tracking-[0.12em] text-slate-500">Source Systems Reviewed</p>
            <p className="font-semibold text-slate-900">{data.dataSources.length}</p>
          </div>
          <div>
            <p className="text-xs uppercase tracking-[0.12em] text-slate-500">Significant Changes</p>
            <p className="font-semibold text-slate-900">{rankedSignals.length}</p>
          </div>
          <div>
            <p className="text-xs uppercase tracking-[0.12em] text-slate-500">Last Generated</p>
            <p className="font-semibold text-slate-900">{new Date(lastGeneratedAt).toLocaleString("en-ZM")}</p>
          </div>
        </div>
      </section>

      {storyPack.leadStory ? (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <p className="text-xs uppercase tracking-[0.12em] text-slate-500">Lead Story</p>
          <h2 className={`mt-2 font-serif text-slate-900 ${presentationMode ? "text-4xl" : "text-3xl"}`}>{storyPack.leadStory.title}</h2>
          <p className="mt-2 text-sm text-slate-700">{storyPack.leadStory.description}</p>
          <p className="mt-2 rounded-xl bg-slate-50 p-3 text-sm text-slate-700">
            <span className="font-semibold text-slate-900">Why it matters:</span> {storyPack.leadStory.whyItMatters}
          </p>
          <p className="mt-2 text-xs text-slate-500">{storyPack.leadStory.rankExplanation}</p>
        </section>
      ) : null}

      <section className="grid gap-4 lg:grid-cols-2">
        {sections
          .filter((section) => section !== "Lead Story" && section !== "Executive Decisions")
          .map((section) => {
            const stories = grouped.get(section) ?? [];
            return (
              <article key={section} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <h3 className={`font-serif text-slate-900 ${presentationMode ? "text-[1.75rem]" : "text-2xl"}`}>{section}</h3>
                <div className="mt-3 space-y-3">
                  {stories.slice(0, 4).map((story) => (
                    <div key={story.id} className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                      <p className="text-xs uppercase tracking-wide text-slate-500">{story.severity} • {story.owner}</p>
                      <p className="mt-1 text-sm font-semibold text-slate-900">{story.title}</p>
                      <p className="mt-1 text-sm text-slate-700">{story.description}</p>
                      <p className="mt-2 text-xs text-slate-600"><span className="font-semibold">Source:</span> {story.source}</p>
                      <p className="text-xs text-slate-600"><span className="font-semibold">Confidence:</span> {story.confidenceScore}%</p>
                      {story.staleDataWarning ? (
                        <p className="mt-2 rounded-md bg-amber-100 px-2 py-1 text-xs text-amber-900">Warning: Based on stale data.</p>
                      ) : null}
                    </div>
                  ))}
                  {stories.length === 0 ? <p className="text-sm text-slate-500">No stories currently generated for this section.</p> : null}
                </div>
              </article>
            );
          })}
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h3 className={`font-serif text-slate-900 ${presentationMode ? "text-[1.75rem]" : "text-2xl"}`}>Executive Decisions</h3>
        <div className="mt-3 space-y-2">
          {storyPack.decisionsRequired.map((decision) => (
            <div key={decision.id} className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm text-slate-800">
              <p className="font-semibold">{decision.title}</p>
              <p className="mt-1 text-xs text-slate-600">Owner: {decision.owner} • Deadline: {decision.deadline}</p>
              <p className="mt-1 text-xs text-slate-600">Impact: {decision.impact}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
