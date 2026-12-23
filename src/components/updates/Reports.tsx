"use client";

import Link from "next/link";
import { useState } from "react";
import { FormError } from "@/components/account/AccountShell";
import { EmptyRow, LoadState, TableCard } from "@/components/admin/shared";
import { NewCommitmentDrawer } from "@/components/commitments/NewCommitmentDrawer";
import type { Commitment } from "@/components/commitments/shared";
import { useLoad } from "@/components/issues/shared";
import { scopeFor } from "@/server/permissions";
import type { WorkspacePayload } from "@/state/shared-sync";
import { formatPeriod, Period, purposeLabels, Report, statusChip, statusLabels } from "./shared";

const cell = "px-4 py-2.5 tabular-nums text-[var(--ink-2)]";

export function Reports({ periods }: { periods: Period[] }) {
  return (
    <TableCard title="Reports" description="The updates you may read, by the date they were due." head={["Update", "Due date", "Requested", "Submitted", "Late", "Missing"]}>
      {periods.map((p) => (
        <tr key={`${p.templateId}-${p.period}`} className="border-t border-[var(--line)] row-hover">
          <th scope="row" className="min-w-48 px-4 py-2.5 font-medium">
            <Link href={`/updates?tab=reports&template=${encodeURIComponent(p.templateId)}&period=${encodeURIComponent(p.period)}`} className="underline underline-offset-2">
              {p.name}<span className="sr-only"> for {formatPeriod(p.period)}</span>
            </Link>
          </th>
          <td className={`${cell} whitespace-nowrap`}>{formatPeriod(p.period)}</td>
          <td className={cell}>{p.requested}</td>
          <td className={cell}>{p.submitted}</td>
          <td className={cell}>{p.late}</td>
          <td className={cell}>{p.missing ? <span className="chip chip-critical">{p.missing}</span> : 0}</td>
        </tr>
      ))}
      {!periods.length ? <EmptyRow columns={6}>There are no reports for you to read yet.</EmptyRow> : null}
    </TableCard>
  );
}

const who = (x: { person: string; department: string | null }) => (x.department ? `${x.person} (${x.department})` : x.person);

export function CombinedReport({ template, period, shared }: { template: string; period: string; shared: WorkspacePayload }) {
  const { data, error, reload } = useLoad<{ report: Report }>(`/api/v1/updates/report?template=${encodeURIComponent(template)}&period=${encodeURIComponent(period)}`);
  const back = <Link href="/updates?tab=reports" className="btn btn-sm">Back to reports</Link>;
  if (!data) return <div className="max-w-3xl space-y-3">{back}<LoadState error={error} retry={() => void reload()} /></div>;
  const r = data.report;

  return (
    <div className="max-w-3xl space-y-4 [overflow-wrap:anywhere]">
      {back}
      <FormError message={error} />
      <div>
        <h3 className="text-xl font-semibold">{r.name}</h3>
        <p className="text-sm text-[var(--ink-3)]">For {formatPeriod(r.period)}. {r.submitted} of {r.requested} submitted.</p>
        <p className="text-sm text-[var(--ink-2)]">This report combines what people wrote. It is not an AI summary.</p>
      </div>

      <section className="card card-pad space-y-2">
        <h4 className="text-sm font-semibold">Missing</h4>
        {r.missing.length ? (
          <ul className="space-y-1 text-sm">
            {r.missing.map((m, i) => (
              <li key={i} className="flex flex-wrap items-center gap-2">{who(m)}<span className={m.overdue ? "chip chip-critical" : "chip"}>{m.overdue ? "Overdue" : "Not due yet"}</span></li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-[var(--ink-3)]">Nobody. Everyone has submitted.</p>
        )}
      </section>

      <section className="card card-pad space-y-2">
        <h4 className="text-sm font-semibold">Statuses</h4>
        {r.statuses.length ? (
          <ul className="space-y-1 text-sm">
            {r.statuses.map((s, i) => (
              <li key={i} className="flex flex-wrap items-center gap-2">
                {who(s)}
                <span className={statusChip(s.status)}>{s.status ? statusLabels[s.status] : "No status"}</span>
                {s.late ? <span className="chip chip-warn">Submitted late</span> : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-[var(--ink-3)]">Nothing has been submitted yet.</p>
        )}
      </section>

      <FollowUps actions={r.suggestedActions} shared={shared} />

      {r.sections.map((s) => (
        <section key={s.purpose} className="card card-pad space-y-3">
          <h4 className="text-sm font-semibold">{purposeLabels[s.purpose]}</h4>
          {s.entries.map((e, i) => (
            <div key={i}>
              <p className="text-xs text-[var(--ink-3)]"><strong className="text-[var(--ink-1)]">{who(e)}</strong> · {e.question}</p>
              <p className="whitespace-pre-wrap text-sm">{e.text}</p>
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}

function FollowUps({ actions, shared }: { actions: Report["suggestedActions"]; shared: WorkspacePayload }) {
  const [chosen, setChosen] = useState<number | null>(null);
  const [made, setMade] = useState<number[]>([]);
  const mayCreate = scopeFor(shared.member.permissions, "actions", "write") !== "none";
  const action = chosen === null ? undefined : actions[chosen];
  if (!actions.length) return null;
  return (
    <section className="card card-pad space-y-2">
      <h4 className="text-sm font-semibold">Suggested follow-ups</h4>
      <p className="text-xs text-[var(--ink-3)]">Taken from blockers, risks and requests for support. Nothing is created until you confirm it.</p>
      <ul className="space-y-2">
        {actions.map((a, i) => (
          <li key={i} className="flex flex-wrap items-center gap-2 border-t border-[var(--line)] pt-2 text-sm">
            <div className="min-w-0 flex-1 basis-48">
              <p>{a.title}</p>
              <p className="text-xs text-[var(--ink-3)]">{a.owner}: {a.because}</p>
            </div>
            {a.urgent ? <span className="chip chip-critical">Off track</span> : null}
            {made.includes(i) ? <span className="chip chip-good">Created</span> : mayCreate ? (
              <button type="button" className="btn btn-sm" aria-label={`Create commitment: ${a.title}`} onClick={() => setChosen(i)}>Create commitment</button>
            ) : null}
          </li>
        ))}
      </ul>
      {action ? (
        <FollowUpForm
          action={action}
          shared={shared}
          onClose={() => setChosen(null)}
          onCreated={() => {
            setMade((now) => [...now, chosen!]);
            setChosen(null);
          }}
        />
      ) : null}
    </section>
  );
}

function FollowUpForm({ action, shared, onClose, onCreated }: { action: Report["suggestedActions"][number]; shared: WorkspacePayload; onClose: () => void; onCreated: () => void }) {
  const { data } = useLoad<{ commitments: Commitment[] }>("/api/v1/commitments");
  return (
    <NewCommitmentDrawer
      shared={shared}
      all={data?.commitments ?? []}
      initial={{ title: action.title, owner: action.ownerId }}
      onClose={onClose}
      onCreated={async () => onCreated()}
    />
  );
}
