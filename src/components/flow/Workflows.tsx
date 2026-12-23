"use client";

import { useState } from "react";
import { FormError, useSubmit } from "@/components/account/AccountShell";
import { LoadState } from "@/components/admin/shared";
import { useLoad } from "@/components/issues/shared";
import { useToast } from "@/components/ui/Toast";
import { api, WorkspacePayload } from "@/state/shared-sync";
import { blankDefinition, Builder } from "./Builder";
import { Definition, recordFields, roleName, stepWords, triggerWords, Workflow } from "./model";
import { templates } from "./templates";

const definitionOf = (w: Workflow): Definition => ({
  id: w.id, version: w.version, name: w.name, description: w.description, fields: w.fields, amountField: w.amountField, currency: w.currency,
  trigger: w.trigger!, steps: w.steps!, active: w.active,
});

export function Workflows({ shared }: { shared: WorkspacePayload }) {
  const { data, error, reload } = useLoad<{ workflows: Workflow[] }>("/api/v1/workflows");
  const [editing, setEditing] = useState<Definition | null>(null);
  const { busy, error: failed, run } = useSubmit();
  const { pushToast } = useToast();
  const names = { member: (id: string) => shared.members.find((m) => m.id === id)?.name ?? "someone no longer active", role: roleName };

  const toggle = (w: Workflow) => {
    if (busy) return;
    void run(async () => {
      const workflow = { ...definitionOf(w), active: !w.active };
      if (!w.active && (w.kind === "tracker" || w.kind === "record")) {
        const { matching } = await api<{ matching: number }>("/api/v1/workflows", "POST", { workflow, preview: true });
        if (!window.confirm(`${matching} ${matching === 1 ? "row matches" : "rows match"} now. Each starts this once. Automatic steps will run with your access. Switch it on?`)) return;
      } else if (w.kind !== "request" && !window.confirm(`Saving this makes automatic steps run with your access. Switch it ${w.active ? "off" : "on"}?`)) return;
      await api("/api/v1/workflows", "POST", { workflow });
      pushToast(workflow.active ? "Switched on" : "Switched off");
      await reload();
    });
  };

  if (editing)
    return <Builder key={editing.id ?? editing.name} initial={editing} shared={shared} onClose={() => setEditing(null)} onSaved={async () => { await reload(); setEditing(null); }} />;
  if (!data) return <LoadState error={error} retry={() => void reload()} />;

  return (
    <div className="space-y-4">
      <FormError message={error ?? failed} />
      <section className="card card-pad space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">Start a new workflow</h3>
          <button type="button" className="btn btn-sm btn-primary" onClick={() => setEditing(blankDefinition(shared.tenant.currency))}>Start from blank</button>
        </div>
        <details open={!data.workflows.length}>
          <summary className="cursor-pointer text-sm font-medium">Start from a template</summary>
          <p className="mt-1 text-xs text-[var(--ink-3)]">A template fills in the builder. Check who approves, then save it.</p>
          <ul className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {templates.map((t) => (
              <li key={t.name} className="min-w-0">
                <button type="button" className="h-full w-full rounded-xl border border-[var(--line)] p-3 text-left row-hover" onClick={() => setEditing(t.build(shared.tenant.currency))}>
                  <span className="block text-sm font-medium">{t.name}</span>
                  <span className="block text-xs text-[var(--ink-3)]">{t.summary}</span>
                </button>
              </li>
            ))}
          </ul>
        </details>
      </section>

      {data.workflows.map((w) => {
        const fields = w.trigger?.kind === "record" ? (recordFields[w.trigger.collection] ?? w.fields) : w.fields;
        return (
          <section key={w.id} className="card card-pad space-y-2 [overflow-wrap:anywhere]">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="mr-auto text-sm font-semibold">{w.name}</h3>
              <span className={w.active ? "chip chip-good" : "chip"}>{w.active ? "On" : "Off"}</span>
              {w.trigger && w.steps && w.canEdit ? (
                <>
                  <button type="button" className="btn btn-sm" disabled={busy} onClick={() => setEditing(definitionOf(w))}>Change</button>
                  <button type="button" className="btn btn-sm" disabled={busy} onClick={() => toggle(w)}>{w.active ? "Switch off" : "Switch on"}</button>
                </>
              ) : null}
            </div>
            <p className="text-xs text-[var(--ink-3)]">
              {w.description ? `${w.description} ` : ""}Last saved by {w.owner}. {w.runs === null ? "" : `${w.runs} started.`}
              {w.kind !== "request" ? ` Automatic steps run with ${w.owner}'s access.` : ""}
            </p>
            {w.trigger && w.steps ? (
              <details>
                <summary className="cursor-pointer text-sm font-medium">What it does</summary>
                <p className="mt-2 text-sm">{triggerWords(w.trigger, fields)}</p>
                <ol className="mt-1 list-decimal space-y-1 pl-5 text-sm">
                  {w.steps.map((s, i) => <li key={i}>{stepWords(s, fields, names)}</li>)}
                </ol>
              </details>
            ) : null}
          </section>
        );
      })}
      {!data.workflows.length ? <p className="card card-pad text-sm text-[var(--ink-3)]">No workflows yet.</p> : null}
    </div>
  );
}
