"use client";

import { useState } from "react";
import { Field, FormError, SubmitButton, useSubmit } from "@/components/account/AccountShell";
import { api } from "@/state/shared-sync";
import { ImportNewTracker } from "./ImportPanel";
import { emptyDef, TrackerDef } from "./shared";
import { fromTemplate, templates } from "./templates";

const modes = [["template", "From a template"], ["file", "From a file"], ["blank", "Blank"]] as const;
const blank: TrackerDef = { ...emptyDef, fields: [{ key: "name", label: "Name", type: "text", required: true }] };

export function NewTracker({ canImport, onDone, onClose }: { canImport: boolean; onDone: (id: string, design: boolean) => void; onClose: () => void }) {
  const [mode, setMode] = useState<(typeof modes)[number][0]>("template");
  const [picked, setPicked] = useState("");
  const [name, setName] = useState("");
  const { busy, error, run } = useSubmit();
  const template = templates.find((t) => t.id === picked);
  const create = (def: TrackerDef, design: boolean) =>
    run(async () => onDone((await api<{ id: string }>("/api/v1/trackers", "POST", { tracker: { ...def, name } })).id, design));

  return (
    <section className="card card-pad space-y-4" aria-label="New tracker">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="mr-auto text-sm font-semibold">New tracker</h3>
        <div className="seg flex-wrap" role="group" aria-label="Start">
          {modes.filter(([id]) => id !== "file" || canImport).map(([id, label]) => <button key={id} type="button" aria-pressed={mode === id} data-active={mode === id} onClick={() => setMode(id)}>{label}</button>)}
        </div>
        <button type="button" className="btn btn-sm" onClick={onClose}>Close</button>
      </div>
      {mode === "file" ? (
        <ImportNewTracker onDone={(id) => onDone(id, false)} />
      ) : (
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void create(mode === "blank" ? blank : fromTemplate(template!), mode === "blank"); }}>
          {mode === "template" ? (
            <fieldset className="space-y-2">
              <legend className="sr-only">Template</legend>
              {[...new Set(templates.map((t) => t.group))].map((group) => (
                <div key={group}>
                  <p className="kicker mb-1">{group}</p>
                  <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {templates.filter((t) => t.group === group).map((t) => (
                      <label key={t.id} className="flex cursor-pointer items-start gap-2 rounded-xl border border-[var(--line)] p-2 text-sm row-hover">
                        <input type="radio" name="template" required className="mt-1" checked={picked === t.id} onChange={() => { setPicked(t.id); setName(t.name); }} />
                        <span><span className="font-medium">{t.name}</span><span className="block text-xs text-[var(--ink-3)]">{t.description}</span></span>
                      </label>
                    ))}
                  </div>
                </div>
              ))}
            </fieldset>
          ) : null}
          <Field label="Name" required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
          <FormError message={error} />
          <SubmitButton busy={busy} className="btn btn-primary">Create tracker</SubmitButton>
        </form>
      )}
    </section>
  );
}
