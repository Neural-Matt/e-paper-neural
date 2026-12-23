"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { EmptyRow, LoadState, TableCard } from "@/components/admin/shared";
import { formatDay } from "@/components/commitments/shared";
import { useLoad } from "@/components/issues/shared";
import { PageHeader } from "@/components/ui/PageHeader";
import type { WorkspacePayload } from "@/state/shared-sync";
import { NewTracker } from "./NewTracker";
import { canCreate, levelLabels, TrackerSummary } from "./shared";

const cell = "px-4 py-2.5 text-[var(--ink-2)]";

export function TrackerList({ shared }: { shared: WorkspacePayload }) {
  const router = useRouter();
  const { data, error, reload } = useLoad<{ trackers: TrackerSummary[] }>("/api/v1/trackers");
  const [creating, setCreating] = useState(false);
  const [archived, setArchived] = useState(false);
  const all = data?.trackers ?? [];
  const rows = all.filter((t) => Boolean(t.archivedAt) === archived);
  return (
    <div className="space-y-5">
      <PageHeader
        title="Trackers"
        description="Your own lists and registers, with formulas, boards and charts."
        actions={canCreate(shared) ? <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>New tracker</button> : null}
      />
      {creating ? <NewTracker canImport={shared.member.permissions.capabilities.includes("data.import")} onClose={() => { setCreating(false); void reload(); }} onDone={(id, design) => router.push(`/trackers?id=${encodeURIComponent(id)}${design ? "&design=1" : ""}`)} /> : null}
      {!data ? (
        <LoadState error={error} retry={() => void reload()} />
      ) : (
        <TableCard
          title={archived ? "Archived trackers" : "Trackers"}
          head={["Name", "Department", "Rows", "Last change", "Your access"]}
          action={all.some((t) => t.archivedAt) ? <button type="button" className="btn btn-sm" aria-pressed={archived} onClick={() => setArchived(!archived)}>{archived ? "Show current" : "Show archived"}</button> : null}
        >
          {rows.map((t) => (
            <tr key={t.id} className="border-t border-[var(--line)] row-hover">
              <th scope="row" className="min-w-52 px-4 py-2.5 font-medium">
                <Link href={`/trackers?id=${encodeURIComponent(t.id)}`} className="hover:underline">{t.name}</Link>
                {t.description ? <span className="block text-xs font-normal text-[var(--ink-3)]">{t.description}</span> : null}
              </th>
              <td className={cell}>{t.audience === "unit" ? t.unit : t.audience === "everyone" ? "Everyone" : "—"}</td>
              <td className={cell}>{t.rows.toLocaleString("en-GB")}</td>
              <td className={`${cell} whitespace-nowrap`}>{formatDay(t.lastChange ?? t.updatedAt)}</td>
              <td className={cell}>{levelLabels[t.level]}</td>
            </tr>
          ))}
          {!rows.length ? <EmptyRow columns={5}>{canCreate(shared) ? "No trackers yet. Create one from a template or a file." : "No trackers have been shared with you."}</EmptyRow> : null}
        </TableCard>
      )}
    </div>
  );
}
