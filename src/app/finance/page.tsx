"use client";

import { BudgetActualChart, CostCategoryChart, ReceivablesChart, RevenueTrendChart } from "@/components/charts/Charts";
import { ChartCard } from "@/components/ui/ChartCard";
import { PageHeader } from "@/components/ui/PageHeader";
import { useDemoStore } from "@/state/demo-store";

export default function FinancePage() {
  const { data, rankedSignals } = useDemoStore();
  const financeExceptions = rankedSignals.filter((signal) => signal.category === "Finance" && signal.severity !== "Positive").slice(0, 4);

  return (
    <div className="space-y-6">
      <PageHeader title="Executive Finance" description="Revenue, expenditure, approvals and cash-risk visibility for executive decisions." />

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {data.financeMetrics.map((metric) => (
          <article key={metric.id} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <p className="text-xs uppercase tracking-wide text-slate-500">{metric.label}</p>
            <p className="mt-2 text-2xl font-semibold text-slate-900">{metric.value}</p>
            <p className="mt-1 text-sm text-slate-600">{metric.delta}</p>
          </article>
        ))}
      </section>

      <section className="grid gap-4 xl:grid-cols-2">
        <ChartCard title="Budget vs Actual Expenditure">
          <BudgetActualChart data={data.charts.budgetVsActual as Array<{ month: string; budget: number; actual: number }>} />
        </ChartCard>
        <ChartCard title="Monthly Revenue Trend">
          <RevenueTrendChart data={data.charts.monthlyRevenue as Array<{ month: string; value: number }>} />
        </ChartCard>
        <ChartCard title="Cost Categories">
          <CostCategoryChart data={data.charts.costCategories as Array<{ name: string; value: number }>} />
        </ChartCard>
        <ChartCard title="Receivables Ageing">
          <ReceivablesChart data={data.charts.receivablesAging as Array<{ bucket: string; value: number }>} />
        </ChartCard>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="font-serif text-2xl text-slate-900">Finance Exception Stories</h2>
        <ul className="mt-4 grid gap-3 md:grid-cols-2">
          {financeExceptions.map((exception) => (
            <li key={exception.id} className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              {exception.title}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
