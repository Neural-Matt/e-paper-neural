"use client";

import { useRouter } from "next/navigation";
import { Check, MessageSquareText, Plus } from "lucide-react";
import { Signal } from "@/data/types";
import { Drawer } from "@/components/ui/Drawer";
import { SeverityChip } from "@/components/ui/SignalBits";
import { useToast } from "@/components/ui/Toast";
import { useDemoStore } from "@/state/demo-store";

/** One-click "turn this into an owned action", with undo. */
export function useActOnSignal() {
  const { createActionFromSignal, removeRecord, unreviewSignal } = useDemoStore();
  const { pushToast } = useToast();
  return (signal: Signal) => {
    const action = createActionFromSignal(signal);
    pushToast(`Action assigned to ${action.owner}, due ${new Date(`${action.dueDate}T00:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}`, {
      action: {
        label: "Undo",
        onClick: () => {
          removeRecord("actions", action.id);
          unreviewSignal(signal.id);
        },
      },
    });
  };
}

export function SignalDrawer({ signal, onClose }: { signal: Signal | null; onClose: () => void }) {
  const router = useRouter();
  const act = useActOnSignal();
  const { markSignalsReviewed, reviewedSignalIds, actions } = useDemoStore();
  if (!signal) return null;
  const reviewed = reviewedSignalIds.includes(signal.id);
  const linked = actions.filter((a) => a.story === signal.title || (signal.relatedRecordId && a.relatedRecordId === signal.relatedRecordId));

  return (
    <Drawer
      open
      onClose={onClose}
      title={signal.title}
      subtitle={`${signal.category} · ${signal.owner} · ${signal.source}`}
      footer={
        <>
          <button
            className="btn btn-primary"
            onClick={() => {
              act(signal);
              onClose();
            }}
          >
            <Plus className="h-4 w-4" /> Create action
          </button>
          <button className="btn" onClick={() => router.push(`/ask-titan?q=${encodeURIComponent(`Explain: ${signal.title}. What should we do?`)}`)}>
            <MessageSquareText className="h-4 w-4" /> Ask Titan
          </button>
          {!reviewed ? (
            <button
              className="btn btn-ghost ml-auto"
              onClick={() => {
                markSignalsReviewed([signal.id]);
                onClose();
              }}
            >
              <Check className="h-4 w-4" /> Mark reviewed
            </button>
          ) : null}
        </>
      }
    >
      <div className="space-y-4 text-sm text-[var(--ink-2)]">
        <div className="flex flex-wrap gap-2">
          <SeverityChip severity={signal.severity} />
          <span className="chip">Confidence {signal.confidenceScore}%</span>
          {signal.staleDataWarning ? <span className="chip chip-warn">Based on stale data</span> : null}
        </div>
        <p className="text-[15px] leading-relaxed text-[var(--ink-1)]">{signal.description}</p>
        <section>
          <p className="kicker">Why it matters</p>
          <p className="mt-1">{signal.whyItMatters}</p>
        </section>
        <section className="rounded-xl border border-[var(--line)] bg-[var(--surface-2)] p-3">
          <p className="kicker">Recommended action</p>
          <p className="mt-1 font-medium text-[var(--ink-1)]">{signal.recommendedAction}</p>
        </section>
        <section>
          <p className="kicker">Evidence</p>
          <ul className="mt-1.5 space-y-1">
            {signal.evidence.map((item) => (
              <li key={item} className="flex gap-2">
                <span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-[var(--ink-3)]" />
                {item}
              </li>
            ))}
          </ul>
        </section>
        {linked.length ? (
          <section>
            <p className="kicker">Linked actions</p>
            <ul className="mt-1.5 space-y-1">
              {linked.map((a) => (
                <li key={a.id} className="flex justify-between gap-2 rounded-lg border border-[var(--line)] px-3 py-2">
                  <span className="truncate">{a.title}</span>
                  <span className="shrink-0 text-xs text-[var(--ink-3)]">{a.owner} · {a.status}</span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        <p className="text-xs text-[var(--ink-3)]">
          Rank score {signal.rankScore}. {signal.rankExplanation}
        </p>
      </div>
    </Drawer>
  );
}
