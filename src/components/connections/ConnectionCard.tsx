"use client";

import Link from "next/link";
import { useState } from "react";
import { FormError, useSubmit } from "@/components/account/AccountShell";
import { formatWhen } from "@/components/commitments/shared";
import { num } from "@/components/trackers/ui";
import { api } from "@/state/shared-sync";
import { Connector, counted, hookPath, Run, statusChip, statusLabels } from "./shared";

type Result = Partial<Omit<Run, "at">> & { status: Run["status"] };

function Fetched({ run }: { run: Result }) {
  const counts = run.received === undefined ? "" : ` Received ${num(run.received)}, created ${num(run.created ?? 0)}, updated ${num(run.updated ?? 0)}, rejected ${num(run.rejected ?? 0)}.`;
  if (run.status === "failed") return <FormError message={`Fetch failed. ${run.message ?? "Every row was rejected."}${counts}`} />;
  if (run.status === "partly") return <p role="status" className="rounded-lg bg-[var(--warn-soft)] px-3 py-2 text-sm text-[var(--warn-ink)]">{run.received === 0 ? "The other system answered, but sent nothing." : "Fetched, but some rows were rejected."}{counts}</p>;
  return <p role="status" className="rounded-lg bg-[var(--good-soft)] px-3 py-2 text-sm text-[var(--good-ink)]">Fetched.{counts}</p>;
}

export function ConnectionCard({ connector: c, rows, reload, onEdit, onToken }: { connector: Connector; rows: number | null; reload: () => Promise<void>; onEdit: () => void; onToken: (token: string) => void }) {
  const { busy, error, run } = useSubmit();
  const [result, setResult] = useState<Result | null>(null);
  const last = c.runs[0];
  const fetchNow = () =>
    run(async () => {
      setResult(null);
      const reply = await api<{ run: Result }>("/api/v1/connectors", "PATCH", { id: c.id });
      setResult(reply.run);
      await reload();
    });
  const change = (action: "delete" | "forgetKey" | "newToken", question: string) => {
    if (!busy && window.confirm(question)) void run(async () => {
      const { token } = await api<{ token: string | null }>("/api/v1/connectors", "DELETE", { id: c.id, action });
      if (token) onToken(token);
      await reload();
    });
  };
  const count = (key: "received" | "created" | "updated" | "rejected") => (counted(last) ? num(last[key]) : "not known");
  const next = !c.active ? "None while paused" : c.kind === "webhook" ? "When the other system sends data" : c.nextAt ? formatWhen(c.nextAt) : "not known";
  const facts: Array<[string, React.ReactNode]> = [
    ["Access key", c.kind === "webhook" ? "Token issued. Only a fingerprint is stored." : c.hasSecret ? "Stored" : "None stored"],
    ["Last success", c.lastSuccess ? formatWhen(c.lastSuccess) : "None yet"],
    ["Last attempt", c.lastAttempt ? formatWhen(c.lastAttempt) : "None yet"],
    ["Next run", next],
    ["Owner", c.owner],
    ["Tracker", <Link key="t" href={`/trackers?id=${encodeURIComponent(c.trackerId)}`} className="underline">{c.tracker}</Link>],
    ["Rows in the tracker", rows === null ? "not known" : num(rows)],
    ["Quality", c.quality === null ? "not measured" : `${num(c.quality)}% (share of rows accepted in the last completed run)`],
    ["Rows received, last run", count("received")],
    ["Rows created, last run", count("created")],
    ["Rows updated, last run", count("updated")],
    ["Rows rejected, last run", count("rejected")],
  ];
  return (
    <article className="card card-pad min-w-0 space-y-3" aria-label={c.name}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="mr-auto break-words font-semibold">{c.name}</h3>
        <span className="chip">{c.kind === "pull" ? "Titan fetches" : "Webhook"}</span>
        {!c.active ? <span className="chip">Paused</span> : null}
        <span className={statusChip[c.status]}>{statusLabels[c.status]}</span>
      </div>
      {c.status === "failed" && last?.message ? <p className="break-words text-sm text-[var(--critical-ink)]">{last.message}</p> : null}
      <p className="text-sm">
        <span className="block text-xs text-[var(--ink-3)]">{c.kind === "pull" ? "Source address" : "Receiving address"}</span>
        <span className="break-all">{c.kind === "pull" ? c.url : hookPath(c.id)}</span>
      </p>
      <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-2 lg:grid-cols-4">
        {facts.map(([term, value]) => (
          <div key={term} className="min-w-0">
            <dt className="text-xs text-[var(--ink-3)]">{term}</dt>
            <dd className="break-words">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-wrap gap-2">
        {c.kind === "pull" ? <button type="button" className="btn btn-sm btn-primary" disabled={busy} onClick={() => void fetchNow()}>{busy ? "Fetching..." : "Fetch now"}</button> : null}
        <button type="button" className="btn btn-sm" onClick={onEdit}>Edit</button>
        {c.kind === "webhook" ? <button type="button" className="btn btn-sm" disabled={busy} onClick={() => change("newToken", "Issue a new token? The old one stops working at once.")}>New token</button> : c.hasSecret ? <button type="button" className="btn btn-sm" disabled={busy} onClick={() => change("forgetKey", "Remove the stored access key?")}>Remove access key</button> : null}
        <button type="button" className="btn btn-sm" disabled={busy} onClick={() => change("delete", `Delete "${c.name}" and its run history? Rows already in the tracker stay.`)}>Delete</button>
      </div>
      <FormError message={error} />
      {result ? <Fetched run={result} /> : null}
      {last?.problems.length ? (
        <details>
          <summary className="cursor-pointer text-sm font-medium">Rejected rows from the last run</summary>
          <p className="pt-2 text-xs text-[var(--ink-3)]">Row numbers count the rows received. Up to 100 reasons are kept.</p>
          <ul className="max-h-56 space-y-1 overflow-y-auto pt-1 text-sm">
            {last.problems.map((p, i) => <li key={`${p.row}-${i}`} className="break-words"><strong>Row {p.row}:</strong> {p.errors.join(" ")}</li>)}
          </ul>
        </details>
      ) : null}
      <details>
        <summary className="cursor-pointer text-sm font-medium">Run history ({c.runs.length})</summary>
        {c.runs.length ? (
          <div className="mt-2 overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <thead className="bg-[var(--surface-2)] text-[11px] uppercase tracking-wide text-[var(--ink-3)]">
                <tr>{["When", "Result", "Received", "Created", "Updated", "Rejected", "Tracker rows", "Note"].map((h) => <th key={h} scope="col" className="px-3 py-2 font-semibold">{h}</th>)}</tr>
              </thead>
              <tbody>
                {c.runs.map((r, i) => (
                  <tr key={`${r.at}-${i}`} className="border-t border-[var(--line)] align-top">
                    <th scope="row" className="whitespace-nowrap px-3 py-2 font-medium">{formatWhen(r.at)}</th>
                    <td className="whitespace-nowrap px-3 py-2">{r.status === "ok" ? "Succeeded" : r.status === "partly" ? "Partly" : "Failed"}</td>
                    {(["received", "created", "updated", "rejected"] as const).map((k) => <td key={k} className="px-3 py-2">{counted(r) ? num(r[k]) : "not known"}</td>)}
                    <td className="px-3 py-2">{r.trackerRows === null ? "not known" : num(r.trackerRows)}</td>
                    <td className="min-w-48 px-3 py-2">{r.message}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="pt-2 text-sm text-[var(--ink-3)]">No runs yet.</p>}
        {c.runs.length === 20 ? <p className="pt-1 text-xs text-[var(--ink-3)]">The latest 20 runs are shown.</p> : null}
      </details>
    </article>
  );
}
