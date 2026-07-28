import { ArrowDownRight, ArrowRight, ArrowUpRight } from "lucide-react";
import { KPI } from "@/data/types";
import { cn } from "@/lib/utils";

export function MetricCard({ kpi }: { kpi: KPI }) {
  return (
    <article className="rounded-2xl border border-slate-200 bg-[#fbfaf6] p-4 shadow-sm">
      <p className="text-xs uppercase tracking-[0.12em] text-slate-500">{kpi.label}</p>
      <div className="mt-2 flex items-end justify-between">
        <p className="text-2xl font-semibold text-slate-900">{kpi.value}</p>
        <span
          className={cn(
            "inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-semibold",
            kpi.tone === "positive" && "bg-emerald-100 text-emerald-900",
            kpi.tone === "warning" && "bg-amber-100 text-amber-900",
            kpi.tone === "critical" && "bg-red-100 text-red-900",
          )}
        >
          {kpi.deltaDirection === "up" ? (
            <ArrowUpRight className="h-3.5 w-3.5" />
          ) : kpi.deltaDirection === "down" ? (
            <ArrowDownRight className="h-3.5 w-3.5" />
          ) : (
            <ArrowRight className="h-3.5 w-3.5" />
          )}
          {kpi.delta}
        </span>
      </div>
      <p className="mt-3 text-sm text-slate-600">{kpi.context}</p>
    </article>
  );
}
