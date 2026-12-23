"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { FormError, useSubmit } from "@/components/account/AccountShell";
import { LoadState } from "@/components/admin/shared";
import { formatWhen } from "@/components/commitments/shared";
import { useLoad } from "@/components/issues/shared";
import { api, WorkspacePayload } from "@/state/shared-sync";
import { ScenarioForm } from "./ScenarioForm";
import { ScenarioView } from "./ScenarioView";
import type { Scenario } from "./shared";

export function Scenarios({ shared }: { shared: WorkspacePayload }) {
  const router = useRouter();
  const id = useSearchParams().get("id");
  const { data, error, reload } = useLoad<{ scenarios: Scenario[] }>("/api/v1/scenarios");
  const [editing, setEditing] = useState<Scenario | "new" | null>(null);
  const remove = useSubmit();
  if ((shared.member.permissions.resources.finance?.read ?? "none") === "none") return <p className="card card-pad text-sm text-[var(--ink-2)]">You need access to finance records to plan scenarios.</p>;
  if (!data) return <LoadState error={error} retry={() => void reload()} />;
  const opened = data.scenarios.find((s) => s.id === id);
  const drop = (s: Scenario) => {
    if (!window.confirm(`Delete "${s.name}"? This cannot be undone.`)) return;
    void remove.run(async () => { await api("/api/v1/scenarios", "DELETE", { id: s.id }); router.replace("/forecasts?tab=scenarios"); await reload(); });
  };
  return (
    <div className="space-y-4">
      <FormError message={error ?? remove.error} />
      {id ? (
        <>
          <Link href="/forecasts?tab=scenarios" className="btn btn-sm no-print">All scenarios</Link>
          {opened ? (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="mr-auto break-words text-lg font-semibold">{opened.name}</h3>
                {opened.mine ? <button type="button" className="btn btn-sm" onClick={() => setEditing(opened)}>Edit</button> : null}
                {opened.mine ? <button type="button" className="btn btn-sm" disabled={remove.busy} onClick={() => drop(opened)}>Delete</button> : null}
              </div>
              <section className="card card-pad space-y-1 text-sm">
                <h4 className="kicker">Facts</h4>
                <p>Saved by {opened.mine ? "you" : opened.owner}, last on {formatWhen(opened.updatedAt)}. {opened.shared ? "Shared with people who can see all finance records." : "Not shared."}</p>
                <p className="text-[var(--ink-3)]">No figure below is read from your finance records. Each one was typed in.</p>
              </section>
              <ScenarioView key={`${opened.id}:${opened.version}`} model={opened.model} />
            </>
          ) : (
            <p className="card card-pad text-sm">This scenario is not available. It may have been deleted or no longer shared.</p>
          )}
        </>
      ) : (
        <div className="max-w-3xl space-y-3">
          <button type="button" className="btn btn-primary" onClick={() => setEditing("new")}>New scenario</button>
          {!data.scenarios.length ? <p className="card card-pad text-sm text-[var(--ink-3)]">No scenarios yet.</p> : null}
          <ul className="space-y-2">
            {data.scenarios.map((s) => (
              <li key={s.id} className="card card-pad min-w-0">
                <Link href={`/forecasts?tab=scenarios&id=${encodeURIComponent(s.id)}`} className="break-words font-semibold hover:underline">{s.name}</Link>
                <p className="text-xs text-[var(--ink-3)]">{s.mine ? "Yours" : s.owner} · {s.model.months} months · {s.model.currency} · {s.shared ? "Shared" : "Not shared"} · changed {formatWhen(s.updatedAt)}</p>
              </li>
            ))}
          </ul>
        </div>
      )}
      {editing ? (
        <ScenarioForm
          scenario={editing === "new" ? null : editing}
          currency={shared.tenant.currency}
          onClose={() => setEditing(null)}
          onReload={async () => { await reload(); setEditing(null); }}
          onSaved={async (made) => { await reload(); setEditing(null); router.push(`/forecasts?tab=scenarios&id=${encodeURIComponent(made)}`); }}
        />
      ) : null}
    </div>
  );
}
