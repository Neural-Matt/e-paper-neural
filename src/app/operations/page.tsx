"use client";

import { useMemo, useState } from "react";
import { RecordTable } from "@/components/data/RecordTable";
import { useActOnSignal } from "@/components/experience/SignalDrawer";
import { InlineNumber } from "@/components/ui/InlineNumber";
import { PageHeader } from "@/components/ui/PageHeader";
import { MiniBar, SeverityDot } from "@/components/ui/SignalBits";
import { useToast } from "@/components/ui/Toast";
import { OperationMetric } from "@/data/types";
import { applyMetricValue } from "@/lib/metric-update";
import { attainment, lowerIsBetter } from "@/lib/metrics";
import { cn } from "@/lib/utils";
import { useDemoStore } from "@/state/demo-store";

export default function OperationsPage() {
  const { data, rankedSignals, upsertRecord } = useDemoStore();
  const { pushToast } = useToast();
  const act = useActOnSignal();
  const [team, setTeam] = useState("All teams");

  const teams = useMemo(() => ["All teams", ...Array.from(new Set(data.operationMetrics.map((m) => m.department ?? "Other")))], [data.operationMetrics]);
  const metrics = data.operationMetrics.filter((m) => team === "All teams" || m.department === team);

  const watchlist = metrics
    .map((m) => ({ m, ratio: attainment(m.label, m.actual, m.target) ?? 1 }))
    .filter((x) => x.ratio < 1)
    .sort((a, b) => a.ratio - b.ratio);

  const signals = rankedSignals
    .filter((s) => s.category === "Operations" || s.category === "KPI" || s.department === "Operations")
    .filter((s) => s.severity !== "Positive")
    .filter((s) => team === "All teams" || s.department === team || s.description.includes(team))
    .slice(0, 6);

  const save = (m: OperationMetric, value: number) => {
    const updated = applyMetricValue(data, "operationMetrics", m.id, value);
    if (!updated) return;
    upsertRecord("operationMetrics", updated as OperationMetric);
    pushToast(`${m.label} updated to ${updated.value}`, { action: { label: "Undo", onClick: () => upsertRecord("operationMetrics", m) } });
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Operations"
        description="Service, quality and throughput against target. Click any number to update it."
        actions={
          <select aria-label="Team filter" className="input w-auto" value={team} onChange={(e) => setTeam(e.target.value)}>
            {teams.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        }
      />

      <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {metrics.map((m) => {
          const ratio = attainment(m.label, m.actual, m.target);
          const pct = ratio === undefined ? undefined : Math.round(ratio * 100);
          return (
            <article key={m.id} className="card card-pad">
              <div className="flex items-start justify-between gap-2">
                <p className="text-xs font-medium text-[var(--ink-3)]">{m.label}</p>
                <span className="text-[11px] text-[var(--ink-3)]">{m.department}</span>
              </div>
              <div className="mt-1">
                <InlineNumber label={m.label} value={m.actual} display={m.value} onSave={(v) => save(m, v)} />
              </div>
              {m.target !== undefined ? (
                <>
                  <div className="mt-2">
                    <MiniBar value={pct ?? 0} tone={pct === undefined ? "neutral" : pct >= 100 ? "good" : pct >= 95 ? "warn" : "critical"} />
                  </div>
                  <p className={cn("mt-1.5 text-xs", pct !== undefined && pct < 95 ? "text-[var(--critical-ink)]" : "text-[var(--ink-3)]")}>
                    Target {lowerIsBetter(m.label) ? "≤" : "≥"} {m.target.toLocaleString()} · {pct}% of target
                  </p>
                </>
              ) : null}
            </article>
          );
        })}
      </section>

      <section className="grid gap-5 lg:grid-cols-2">
        <article className="card">
          <div className="border-b border-[var(--line)] px-5 py-3.5">
            <h3 className="text-sm font-semibold">Watchlist</h3>
            <p className="text-xs text-[var(--ink-3)]">Metrics below target, furthest behind first</p>
          </div>
          <ul>
            {watchlist.map(({ m, ratio }) => (
              <li key={m.id} className="flex items-center gap-3 border-b border-[var(--line)] px-5 py-3 last:border-0">
                <SeverityDot severity={ratio < 0.9 ? "Critical" : "Medium"} />
                <p className="flex-1 text-sm">
                  <span className="font-medium">{m.label}</span> at {m.value} vs target {m.target?.toLocaleString()}
                </p>
                <span className="text-xs tabular-nums text-[var(--critical-ink)]">{Math.round((1 - ratio) * 100)}% gap</span>
              </li>
            ))}
            {watchlist.length === 0 ? <li className="px-5 py-8 text-center text-sm text-[var(--ink-3)]">Every metric is at or above target.</li> : null}
          </ul>
        </article>
        <article className="card">
          <div className="border-b border-[var(--line)] px-5 py-3.5">
            <h3 className="text-sm font-semibold">Operational signals</h3>
            <p className="text-xs text-[var(--ink-3)]">Assign turns a signal into an owned action</p>
          </div>
          <ul>
            {signals.map((s) => (
              <li key={s.id} className="flex items-center gap-2.5 border-b border-[var(--line)] px-5 py-2.5 last:border-0">
                <SeverityDot severity={s.severity} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm">{s.title}</p>
                  <p className="truncate text-xs text-[var(--ink-3)]">{s.owner}</p>
                </div>
                <button className="btn btn-sm" onClick={() => act(s)}>
                  Assign
                </button>
              </li>
            ))}
            {signals.length === 0 ? <li className="px-5 py-8 text-center text-sm text-[var(--ink-3)]">No operational signals for this team.</li> : null}
          </ul>
        </article>
      </section>

      <RecordTable collection="operationMetrics" description="Add new metrics with a target and they join the health score automatically." />
      <RecordTable collection="kpis" title="Company KPIs" description="Executive KPIs tracked against target" />
    </div>
  );
}
