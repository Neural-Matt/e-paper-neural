"use client";

import { useMemo, useState } from "react";
import { BellRing, CheckCircle2 } from "lucide-react";
import { BudgetActualChart, HorizontalBarChart, ReceivablesChart, RevenueTrendChart } from "@/components/charts/Charts";
import { RecordTable } from "@/components/data/RecordTable";
import { useActOnSignal } from "@/components/experience/SignalDrawer";
import { ChartCard } from "@/components/ui/ChartCard";
import { PageHeader } from "@/components/ui/PageHeader";
import { SeverityDot } from "@/components/ui/SignalBits";
import { StatTile } from "@/components/ui/StatTile";
import { useToast } from "@/components/ui/Toast";
import { daysBetween, daysFromNow } from "@/lib/date";
import { formatMoney } from "@/lib/metrics";
import { cn } from "@/lib/utils";
import { useDemoStore } from "@/state/demo-store";

export default function FinancePage() {
  const { data, rankedSignals, createAction, removeRecord, upsertRecord } = useDemoStore();
  const { pushToast } = useToast();
  const act = useActOnSignal();
  const [tab, setTab] = useState<"financeMetrics" | "financeLedger" | "receivables">("financeLedger");

  const exceptions = rankedSignals.filter((s) => s.category === "Finance" && s.severity !== "Positive").slice(0, 6);

  const aging = useMemo(() => {
    const buckets = [
      { bucket: "Current", value: 0 },
      { bucket: "1-30", value: 0 },
      { bucket: "31-60", value: 0 },
      { bucket: "60+", value: 0 },
    ];
    for (const r of data.receivables) {
      const days = daysBetween(new Date(`${r.dueDate}T00:00:00`), new Date());
      const idx = days <= 0 ? 0 : days <= 30 ? 1 : days <= 60 ? 2 : 3;
      buckets[idx].value += r.amount;
    }
    return buckets;
  }, [data.receivables]);

  const budget = data.financeLedger.reduce((s, l) => s + l.budget, 0);
  const actual = data.financeLedger.reduce((s, l) => s + l.actual, 0);
  const overdue = data.receivables.filter((r) => r.status === "Overdue");
  const lines = [...data.financeLedger].sort((a, b) => (b.actual - b.budget) / b.budget - (a.actual - a.budget) / a.budget);

  return (
    <div className="space-y-5">
      <PageHeader title="Finance" description="Spend discipline, collections and cash. Every figure is editable at the bottom of the page." />

      <section className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {data.financeMetrics.slice(0, 8).map((m) => (
          <StatTile key={m.id} label={m.label} value={m.value} delta={m.delta} tone={m.tone} direction={m.delta.startsWith("+") ? "up" : m.delta.startsWith("-") ? "down" : "flat"} onClick={() => setTab("financeMetrics")} />
        ))}
      </section>

      <section className="grid gap-5 xl:grid-cols-3">
        <article className="card xl:col-span-2">
          <div className="flex items-center justify-between border-b border-[var(--line)] px-5 py-3.5">
            <div>
              <h3 className="text-sm font-semibold">Receivables to chase</h3>
              <p className="text-xs text-[var(--ink-3)]">
                {formatMoney(overdue.reduce((s, r) => s + r.amount, 0))} overdue across {overdue.length} accounts
              </p>
            </div>
          </div>
          <ul>
            {[...data.receivables]
              .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
              .map((r) => {
                const days = daysBetween(new Date(`${r.dueDate}T00:00:00`), new Date());
                const late = r.status === "Overdue" || days > 0;
                return (
                  <li key={r.id} className="flex flex-wrap items-center gap-3 border-b border-[var(--line)] px-5 py-2.5 last:border-0">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium">
                        {r.account} <span className="font-normal tabular-nums text-[var(--ink-2)]">{formatMoney(r.amount, "ZMW", false)}</span>
                      </p>
                      <p className={cn("text-xs", late ? "text-[var(--critical-ink)]" : "text-[var(--ink-3)]")}>
                        {late ? `${Math.max(days, 1)} ${Math.max(days, 1) === 1 ? "day" : "days"} overdue` : -days === 0 ? "due today" : `due in ${-days} ${-days === 1 ? "day" : "days"}`} · {r.owner}
                      </p>
                    </div>
                    <div className="flex gap-1.5">
                      {late ? (
                        <button
                          className="btn btn-sm"
                          onClick={() => {
                            const a = createAction({
                              title: `Chase ${r.account} for ${formatMoney(r.amount)}`,
                              owner: r.owner,
                              department: "Finance",
                              dueDate: daysFromNow(2),
                              priority: r.amount > 300000 ? "High" : "Medium",
                              story: `Receivable overdue: ${r.account}`,
                              status: "Open",
                              impact: "Cash collection",
                              comment: "",
                              relatedRecordId: r.id,
                            });
                            pushToast(`Collection chase assigned to ${r.owner}`, { action: { label: "Undo", onClick: () => removeRecord("actions", a.id) } });
                          }}
                        >
                          <BellRing className="h-3.5 w-3.5" /> Chase
                        </button>
                      ) : null}
                      <button
                        className="btn btn-sm"
                        onClick={() => {
                          removeRecord("receivables", r.id);
                          pushToast(`${r.account} marked paid`, { action: { label: "Undo", onClick: () => upsertRecord("receivables", r) } });
                        }}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" /> Paid
                      </button>
                    </div>
                  </li>
                );
              })}
          </ul>
        </article>

        <article className="card">
          <div className="border-b border-[var(--line)] px-5 py-3.5">
            <h3 className="text-sm font-semibold">Exceptions</h3>
            <p className="text-xs text-[var(--ink-3)]">Detected automatically from the ledger and metrics</p>
          </div>
          <ul>
            {exceptions.map((s) => (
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
          </ul>
        </article>
      </section>

      <section className="card card-pad">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-sm font-semibold">Budget lines</h3>
          <p className="text-xs text-[var(--ink-3)]">
            {formatMoney(actual)} spent of {formatMoney(budget)} ({actual > budget ? `${(((actual - budget) / budget) * 100).toFixed(1)}% over` : "within budget"})
          </p>
        </div>
        <ul className="mt-4 space-y-3">
          {lines.map((l) => {
            const pct = (l.actual / l.budget) * 100;
            const over = l.actual > l.budget;
            return (
              <li key={l.id} className="grid items-center gap-x-4 gap-y-1 md:grid-cols-[12rem_1fr_9rem]">
                <p className="text-sm font-medium">{l.category}</p>
                <div className="relative h-3 rounded-full bg-[#eceef2]">
                  <div className="h-full rounded-full" style={{ width: `${Math.min(pct, 100) / 1.25}%`, background: over ? "var(--critical)" : "var(--series-1)" }} />
                  <div className="absolute -top-1 h-5 w-[2px] rounded bg-[var(--ink-1)]" style={{ left: `${100 / 1.25}%` }} title="Budget" />
                  {over ? <div className="absolute top-0 h-3 rounded-r-full bg-[var(--critical)] opacity-60" style={{ left: `${100 / 1.25}%`, width: `${Math.min(pct - 100, 25) / 1.25}%` }} /> : null}
                </div>
                <p className={cn("text-right text-xs tabular-nums", over ? "font-medium text-[var(--critical-ink)]" : "text-[var(--ink-2)]")}>
                  {formatMoney(l.actual)} / {formatMoney(l.budget)} {over ? `(+${(pct - 100).toFixed(0)}%)` : ""}
                </p>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="grid gap-5 xl:grid-cols-2">
        <ChartCard title="Budget vs actual spend" subtitle="Last six months">
          <BudgetActualChart data={data.charts.budgetVsActual as Array<{ month: string; budget: number; actual: number }>} />
        </ChartCard>
        <ChartCard title="Monthly revenue" subtitle="Last six months">
          <RevenueTrendChart data={data.charts.monthlyRevenue as Array<{ month: string; value: number }>} />
        </ChartCard>
        <ChartCard title="Receivables aging" subtitle="Computed live from the receivables register">
          <ReceivablesChart data={aging} />
        </ChartCard>
        <ChartCard title="Spend by cost line" subtitle="Actual spend, ranked">
          <HorizontalBarChart data={data.financeLedger.map((l) => ({ name: l.category, value: l.actual }))} valueFormat="money" />
        </ChartCard>
      </section>

      <section className="space-y-3">
        <div className="seg">
          <button data-active={tab === "financeLedger"} onClick={() => setTab("financeLedger")}>
            Budget lines
          </button>
          <button data-active={tab === "receivables"} onClick={() => setTab("receivables")}>
            Receivables
          </button>
          <button data-active={tab === "financeMetrics"} onClick={() => setTab("financeMetrics")}>
            Headline metrics
          </button>
        </div>
        <RecordTable key={tab} collection={tab} />
      </section>
    </div>
  );
}
