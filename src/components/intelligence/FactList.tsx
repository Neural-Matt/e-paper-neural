"use client";

import Link from "next/link";
import { formatDay } from "@/components/commitments/shared";
import type { Fact, findInsights, gather, Insight } from "@/server/intelligence";

/** GET /api/v1/intelligence */
export type Intelligence = Awaited<ReturnType<typeof gather>> & { insights: ReturnType<typeof findInsights> };

const chip = { critical: "chip chip-critical", warning: "chip chip-warn", info: "chip" };

export function FactList({ facts, limit = 6, empty }: { facts: Fact[]; limit?: number; empty: string }) {
  if (!facts.length) return <p className="text-sm text-[var(--ink-3)]">{empty}</p>;
  const row = (f: Fact) => (
    <li key={f.id} className="border-b border-[var(--line)] py-2.5 last:border-0">
      <Link href={f.link} className="block rounded-lg hover:bg-[var(--surface-2)]">
        <span className="flex flex-wrap items-center gap-1.5">
          <span className="min-w-0 break-words text-sm font-medium text-[var(--ink-1)]">{f.title}</span>
          <span className={chip[f.severity]}>{f.kind}</span>
        </span>
        <span className="mt-0.5 block break-words text-xs text-[var(--ink-3)]">{f.detail}{f.asOf ? ` Date: ${formatDay(f.asOf)}.` : ""}</span>
      </Link>
    </li>
  );
  return (
    <>
      <ul>{facts.slice(0, limit).map(row)}</ul>
      {facts.length > limit ? (
        <details>
          <summary className="cursor-pointer py-2 text-xs font-medium text-[var(--ink-2)]">Show {facts.length - limit} more</summary>
          <ul>{facts.slice(limit).map(row)}</ul>
        </details>
      ) : null}
    </>
  );
}

export function InsightCard({ insight }: { insight: Insight }) {
  return (
    <article className="rounded-xl border border-[var(--line)] p-3.5">
      <h4 className="flex flex-wrap items-center gap-1.5 text-sm font-semibold">{insight.title} <span className={chip[insight.severity]}>{insight.severity === "critical" ? "Critical" : "Watch"}</span></h4>
      <p className="mt-1 text-sm text-[var(--ink-2)]">{insight.why}</p>
      <p className="mt-2 text-sm"><span className="font-semibold">Suggested step:</span> {insight.recommend}</p>
      <details className="mt-2">
        <summary className="cursor-pointer text-xs font-medium text-[var(--ink-2)]">Evidence: {insight.evidence.length} {insight.evidence.length === 1 ? "record" : "records"}</summary>
        <FactList facts={insight.evidence} limit={20} empty="" />
      </details>
      <p className="mt-2 text-xs text-[var(--ink-3)]">{insight.limits}</p>
    </article>
  );
}
