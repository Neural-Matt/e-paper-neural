"use client";

import Link from "next/link";
import { useState } from "react";
import { formatDay, formatWhen } from "@/components/commitments/shared";
import type { EditionSummary } from "./shared";

export function Editions({ editions }: { editions: EditionSummary[] }) {
  const [search, setSearch] = useState("");
  const words = search.trim().toLowerCase();
  const shown = editions.filter((e) => !words || `${e.title} ${e.reader} ${formatDay(e.period)}`.toLowerCase().includes(words));
  if (!editions.length) return <p className="card card-pad text-sm text-[var(--ink-3)]">No briefs yet. Set one up under Schedules. Nobody has shared one with you.</p>;
  return (
    <div className="max-w-3xl space-y-3">
      <input type="search" className="input max-w-md" aria-label="Search briefs" placeholder="Search by name, person or date" value={search} onChange={(e) => setSearch(e.target.value)} />
      {!shown.length ? <p className="text-sm text-[var(--ink-3)]">Nothing matches your search.</p> : null}
      <ul className="space-y-2">
        {shown.map((e) => (
          <li key={e.id} className="card card-pad min-w-0">
            <Link href={`/briefs?id=${encodeURIComponent(e.id)}`} className="break-words font-semibold hover:underline">{e.title}</Link>
            <p className="text-xs text-[var(--ink-3)]">For {formatDay(e.period)} · made {formatWhen(e.createdAt)}{e.mine ? "" : ` · shared by ${e.reader}`}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}
