"use client";

import { Check, Forward, Gavel, PauseCircle } from "lucide-react";
import { useToast } from "@/components/ui/Toast";
import { DecisionItem } from "@/data/types";
import { isPastDate, localDate } from "@/lib/date";
import { useDemoStore } from "@/state/demo-store";

function shortDate(value: string) {
  return new Date(`${value.slice(0, 10)}T00:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

export function DecisionsPanel({ decisions }: { decisions: DecisionItem[] }) {
  const { decide, upsertRecord, createAction } = useDemoStore();
  const { pushToast } = useToast();

  const undoable = (d: DecisionItem, message: string) =>
    pushToast(message, { action: { label: "Undo", onClick: () => upsertRecord("decisions", { ...d }) } });

  return (
    <article id="decisions-required" className="card">
      <div className="border-b border-[var(--line)] px-5 py-3.5">
        <h3 className="flex items-center gap-1.5 text-sm font-semibold">
          <Gavel className="h-3.5 w-3.5" /> Decisions waiting on you
        </h3>
        <p className="text-xs text-[var(--ink-3)]">One click to approve, defer a week, or delegate</p>
      </div>
      <ul>
        {decisions.map((d) => {
          const late = isPastDate(d.deadline);
          return (
            <li key={d.id} className="border-b border-[var(--line)] px-5 py-3.5 last:border-0">
              <p className="text-sm font-medium text-[var(--ink-1)]">{d.title}</p>
              <p className="mt-0.5 text-xs text-[var(--ink-3)]">
                {d.owner} · <span className={late ? "font-medium text-[var(--critical-ink)]" : ""}>{late ? "overdue" : "by"} {shortDate(d.deadline)}</span>
              </p>
              <p className="mt-1 text-xs text-[var(--ink-2)]">{d.impact}</p>
              <div className="mt-2.5 flex gap-1.5">
                <button
                  className="btn btn-sm btn-primary"
                  onClick={() => {
                    decide(d.id, "Approved");
                    undoable(d, "Decision approved");
                  }}
                >
                  <Check className="h-3.5 w-3.5" /> Approve
                </button>
                <button
                  className="btn btn-sm"
                  onClick={() => {
                    const base = Math.max(new Date(`${d.deadline}T00:00:00`).getTime(), Date.now());
                    const deadline = localDate(new Date(base + 7 * 86400000));
                    upsertRecord("decisions", { ...d, status: "Pending", deadline });
                    undoable(d, "Deferred one week");
                  }}
                >
                  <PauseCircle className="h-3.5 w-3.5" /> Defer
                </button>
                <button
                  className="btn btn-sm"
                  onClick={() => {
                    decide(d.id, "Delegated");
                    createAction({
                      title: `Decide: ${d.title}`,
                      owner: d.owner,
                      department: d.businessArea,
                      dueDate: d.deadline,
                      priority: "High",
                      story: "Delegated decision",
                      status: "Open",
                      impact: d.impact,
                      comment: "Delegated from Command Centre",
                    });
                    undoable(d, `Delegated to ${d.owner}`);
                  }}
                >
                  <Forward className="h-3.5 w-3.5" /> Delegate
                </button>
              </div>
            </li>
          );
        })}
        {decisions.length === 0 ? <li className="px-5 py-8 text-center text-sm text-[var(--ink-3)]">No decisions pending.</li> : null}
      </ul>
    </article>
  );
}
