"use client";

import Link from "next/link";
import { Suspense, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowRight, Check, ChevronDown, Trophy, UserPlus } from "lucide-react";
import { KpiTrendChart, RevenueTargetChart } from "@/components/charts/Charts";
import { AiBriefCard } from "@/components/experience/AiBriefCard";
import { SignalDrawer, useActOnSignal } from "@/components/experience/SignalDrawer";
import { Cockpit } from "@/components/intelligence/Cockpit";
import { ChartCard } from "@/components/ui/ChartCard";
import { MiniBar, ScoreRing, SeverityDot } from "@/components/ui/SignalBits";
import { StatTile } from "@/components/ui/StatTile";
import { DecisionsPanel } from "@/components/experience/DecisionsPanel";
import { CommitmentsCard } from "@/components/experience/Commitments";
import { SetupChecklist } from "@/components/experience/SetupChecklist";
import { TodayStrip } from "@/components/experience/TodayStrip";
import { isPastDate } from "@/lib/date";
import { formatMoney, pipelineSummary } from "@/lib/metrics";
import { cn } from "@/lib/utils";
import { useDemoStore } from "@/state/demo-store";

export default function CommandCentrePage() {
  return (
    <Suspense fallback={null}>
      <CommandCentre />
    </Suspense>
  );
}

function CommandCentre() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { data, storyPack, rankedSignals, health, reviewedSignalIds, markSignalsReviewed, shared } = useDemoStore();
  const act = useActOnSignal();
  const [showReviewed, setShowReviewed] = useState(false);

  const storyId = searchParams.get("story");
  const selected = rankedSignals.find((s) => s.id === storyId) ?? null;
  const openStory = (id: string | null) => router.replace(id ? `${pathname}?story=${id}` : pathname, { scroll: false });

  const risks = rankedSignals.filter((s) => s.severity !== "Positive");
  const pending = risks.filter((s) => !reviewedSignalIds.includes(s.id)).slice(0, 7);
  const reviewedCount = risks.slice(0, 20).filter((s) => reviewedSignalIds.includes(s.id)).length;

  const tiles = useMemo(() => {
    const pipeline = pipelineSummary(data);
    const onTrack = data.projects.filter((p) => p.status === "On Track" || p.status === "Completed").length;
    const stuck = data.actions.filter((a) => a.status === "Overdue" || a.status === "Blocked" || (a.status !== "Completed" && isPastDate(a.dueDate))).length;
    const revenue = data.kpis.find((k) => /revenue attainment/i.test(k.label));
    const sla = data.operationMetrics.find((m) => /sla/i.test(m.label));
    const cash = data.financeMetrics.find((m) => /cash/i.test(m.label));
    return [
      { label: "Weighted pipeline", value: formatMoney(pipeline.weighted), context: `${formatMoney(pipeline.total)} open across ${pipeline.open.length} deals`, href: "/commercial", tone: "neutral" as const },
      data.projects.length ? { label: "Projects on track", value: `${onTrack}/${data.projects.length}`, context: `${data.projects.length - onTrack} need attention`, href: "/projects", tone: onTrack / Math.max(data.projects.length, 1) >= 0.7 ? ("positive" as const) : ("warning" as const), delta: `${Math.round((onTrack / Math.max(data.projects.length, 1)) * 100)}%` } : { label: "Projects on track", value: "—", context: "No projects recorded yet", href: "/projects", tone: "neutral" as const },
      { label: "Stuck commitments", value: String(stuck), context: "Overdue or blocked actions", href: "/action-centre?status=Stuck", tone: stuck ? ("critical" as const) : ("positive" as const), delta: stuck ? "act" : "clear" },
      { label: "Revenue attainment", value: revenue?.value ?? "—", context: revenue?.context, href: "/finance", tone: revenue?.tone, delta: revenue?.delta, direction: revenue?.deltaDirection },
      { label: "Client SLA", value: sla?.value ?? "—", context: sla?.target ? `Target ${sla.target}%` : undefined, href: "/operations", tone: sla?.tone },
      { label: "Cash position", value: cash?.value ?? "—", context: cash?.delta, href: "/finance", tone: cash?.tone },
    ];
  }, [data]);

  return (
    <div className="space-y-5">
      <TodayStrip />

      {shared ? <Cockpit shared={shared} /> : null}

      <SetupChecklist />

      <section className="grid gap-5 xl:grid-cols-3">
        <div id="priorities" className="xl:col-span-2">
          <AiBriefCard />
        </div>
        <CommitmentsCard />
      </section>

      <section className="grid gap-5 xl:grid-cols-3">
        <article id="priorities-list" className="card xl:col-span-2 scroll-mt-20">
          <div className="flex items-center justify-between border-b border-[var(--line)] px-5 py-3.5">
            <div>
              <h3 className="text-sm font-semibold">Risks to act on</h3>
              <p className="text-xs text-[var(--ink-3)]">Found in your data, worst first. Click one for the evidence, or assign it as an action in one click.</p>
            </div>
            {pending.length ? (
              <button className="btn btn-ghost btn-sm" onClick={() => markSignalsReviewed(pending.map((p) => p.id))}>
                <Check className="h-3.5 w-3.5" /> Mark all reviewed
              </button>
            ) : null}
          </div>
          <ul>
            {pending.map((signal, idx) => (
              <li key={signal.id} className="group flex items-center gap-3 border-b border-[var(--line)] px-5 py-3 last:border-0 row-hover">
                <span className="w-4 text-xs tabular-nums text-[var(--ink-3)]">{idx + 1}</span>
                <SeverityDot severity={signal.severity} />
                <button className="min-w-0 flex-1 text-left" onClick={() => openStory(signal.id)}>
                  <p className="truncate text-sm font-medium text-[var(--ink-1)]">{signal.title}</p>
                  <p className="truncate text-xs text-[var(--ink-3)]">
                    {signal.severity} · {signal.category} · {signal.owner}
                  </p>
                </button>
                <div className="flex shrink-0 gap-1">
                  <button className="btn btn-sm" onClick={() => act(signal)} title={`Create an action: ${signal.recommendedAction}`}>
                    <UserPlus className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Assign{signal.owner && signal.owner !== "Unassigned" ? ` to ${signal.owner.split(" ")[0]}` : ""}</span>
                  </button>
                  <button className="btn btn-ghost btn-sm" aria-label="Mark reviewed" title="Seen it: hide from this list" onClick={() => markSignalsReviewed([signal.id])}>
                    <Check className="h-3.5 w-3.5" />
                  </button>
                </div>
              </li>
            ))}
            {pending.length === 0 ? <li className="px-5 py-8 text-center text-sm text-[var(--ink-3)]">Inbox zero: every priority has been reviewed.</li> : null}
          </ul>
          {reviewedCount ? (
            <button className="flex w-full items-center gap-1 px-5 py-2.5 text-xs text-[var(--ink-3)] hover:text-[var(--ink-1)]" onClick={() => setShowReviewed((v) => !v)}>
              <ChevronDown className={cn("h-3.5 w-3.5 transition", showReviewed && "rotate-180")} />
              {reviewedCount} reviewed
            </button>
          ) : null}
          {showReviewed ? (
            <ul className="border-t border-[var(--line)] bg-[var(--surface-2)]">
              {risks
                .slice(0, 20)
                .filter((s) => reviewedSignalIds.includes(s.id))
                .map((s) => (
                  <li key={s.id}>
                    <button className="flex w-full items-center gap-3 px-5 py-2 text-left text-sm text-[var(--ink-3)] hover:text-[var(--ink-1)]" onClick={() => openStory(s.id)}>
                      <Check className="h-3.5 w-3.5 text-[var(--good-ink)]" /> <span className="truncate">{s.title}</span>
                    </button>
                  </li>
                ))}
            </ul>
          ) : null}
        </article>

        <DecisionsPanel decisions={storyPack.decisionsRequired} />
      </section>

      <div>
        <h2 className="mb-3 text-xs font-semibold uppercase tracking-wide text-[var(--ink-3)]">Business pulse</h2>
        <section className="grid gap-5 xl:grid-cols-3">
        <article id="company-health" className="card card-pad">
          <div className="flex items-center justify-between">
            <p className="text-sm font-semibold">Company health</p>
            <span className={cn("chip", health.overall === null ? "" : health.overall >= 80 ? "chip-good" : health.overall >= 65 ? "chip-warn" : "chip-critical")}>{health.status}</span>
          </div>
          <div className="mt-4 flex items-center gap-5">
            <ScoreRing score={health.overall} label="Company health" />
            <p className="text-sm text-[var(--ink-3)]">Computed live from finance, pipeline, operations and project records. Updates the moment you change any number.</p>
          </div>
          <div className="mt-5 space-y-3">
            {health.dimensions.map((d) => (
              <Link key={d.key} href={d.href} className="group block rounded-lg p-1.5 -m-1.5 hover:bg-[var(--surface-2)]">
                <div className="flex items-center justify-between text-sm">
                  <span className="font-medium text-[var(--ink-1)]">{d.label}</span>
                  <span className="flex items-center gap-1 tabular-nums text-[var(--ink-2)]">
                    {d.score}
                    <ArrowRight className="h-3 w-3 opacity-0 group-hover:opacity-100" />
                  </span>
                </div>
                <div className="mt-1.5">
                  {d.score === null ? null : <MiniBar value={d.score} />}
                </div>
                <p className="mt-1 text-xs text-[var(--ink-3)]">{d.driver}</p>
              </Link>
            ))}
          </div>
        </article>
      <section className="grid grid-cols-2 content-start gap-3 md:grid-cols-3 xl:col-span-2">
        {tiles.map((t) => (
          <StatTile key={t.label} label={t.label} value={t.value} context={t.context} tone={t.tone ?? "neutral"} delta={t.delta} direction={t.direction} onClick={() => router.push(t.href)} />
        ))}
      </section>
        </section>
      </div>

      <section className="grid gap-5 xl:grid-cols-3">
        <ChartCard title="Revenue vs target" subtitle="Monthly actual against plan" className="xl:col-span-2">
          <RevenueTargetChart data={data.charts.revenueVsTarget as Array<{ month: string; target: number; actual: number }>} />
        </ChartCard>
        <article className="card card-pad">
          <h3 className="flex items-center gap-1.5 text-sm font-semibold">
            <Trophy className="h-3.5 w-3.5 text-[var(--good-ink)]" /> Wins worth sharing
          </h3>
          <ul className="mt-3 space-y-2.5">
            {storyPack.wins.slice(0, 6).map((w) => (
              <li key={w.id} className="border-l-2 border-[var(--good)] pl-3">
                <p className="text-sm text-[var(--ink-1)]">{w.title}</p>
                <p className="text-xs text-[var(--ink-3)]">{w.owner}</p>
              </li>
            ))}
            {storyPack.wins.length === 0 ? <li className="text-sm text-[var(--ink-3)]">No wins detected yet.</li> : null}
          </ul>
        </article>
      </section>

      <ChartCard title="Health trend by area" subtitle="Six-month score history (0–100)">
        <KpiTrendChart data={data.charts.kpiTrend as Array<{ month: string; financial: number; commercial: number; operations: number; projects: number }>} />
      </ChartCard>

      <SignalDrawer signal={selected} onClose={() => openStory(null)} />
    </div>
  );
}
