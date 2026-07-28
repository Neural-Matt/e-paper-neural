import { DecisionItem } from "@/data/types";

export function ExecutiveActionCard({ decision }: { decision: DecisionItem }) {
  return (
    <article className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <h4 className="text-sm font-semibold text-slate-900">{decision.title}</h4>
      <dl className="mt-3 space-y-1 text-sm text-slate-600">
        <div className="flex justify-between gap-3">
          <dt>Owner</dt>
          <dd className="font-medium text-slate-900">{decision.owner}</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt>Business Area</dt>
          <dd className="font-medium text-slate-900">{decision.businessArea}</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt>Deadline</dt>
          <dd className="font-medium text-slate-900">{decision.deadline}</dd>
        </div>
      </dl>
      <p className="mt-3 rounded-xl bg-slate-50 p-2 text-xs text-slate-700">{decision.impact}</p>
    </article>
  );
}
