"use client";

import { useState } from "react";
import { FormError, SubmitButton, useSubmit } from "@/components/account/AccountShell";
import { formatWhen, useLoad } from "@/components/issues/shared";
import { Files } from "@/components/knowledge/Files";
import { Drawer } from "@/components/ui/Drawer";
import type { Value } from "@/lib/formula";
import { api } from "@/state/shared-sync";
import { asInput, FieldInput } from "./FieldInput";
import { Links, show, titleOf, Tracker, TrackerRow } from "./shared";

interface Event { at: string; actor: string | null; action: string; changes: Array<{ field: string; from: Value; to: Value }> }
const words = (v: Value) => (v === null || v === "" ? "—" : typeof v === "boolean" ? (v ? "Yes" : "No") : String(v));

function History({ trackerId, rowId }: { trackerId: string; rowId: string }) {
  const { data, error } = useLoad<{ history: Event[] }>(`/api/v1/trackers/history?tracker=${encodeURIComponent(trackerId)}&row=${encodeURIComponent(rowId)}`);
  if (error) return <FormError message={error} />;
  if (!data) return <p role="status" className="text-sm text-[var(--ink-3)]">Loading...</p>;
  if (!data.history.length) return <p className="text-sm text-[var(--ink-3)]">No history recorded.</p>;
  return (
    <ol className="space-y-2 text-sm">
      {data.history.map((h, i) => (
        <li key={i} className="border-l-2 border-[var(--line)] pl-3">
          <p><strong>{h.actor ?? "Titan"}</strong> {h.action} this row, {formatWhen(h.at)}</p>
          {h.changes.map((c) => <p key={c.field} className="break-words text-xs text-[var(--ink-2)]">{c.field}: {words(c.from)} → {words(c.to)}</p>)}
        </li>
      ))}
    </ol>
  );
}

export function RowDrawer({ tracker, row, links, people, currency, canEdit, initial, onClose, onSaved, onDelete }: {
  tracker: Tracker; row: TrackerRow | null; links: Links; people: string[]; currency: string; canEdit: boolean; initial?: Record<string, string>;
  onClose: () => void; onSaved: () => Promise<void>; onDelete: (id: string) => Promise<void>;
}) {
  const inputs = tracker.fields.filter((f) => f.type !== "formula");
  const [before] = useState<Record<string, string>>(() => Object.fromEntries(inputs.map((f) => [f.key, asInput(row?.data[f.key])])));
  const [values, setValues] = useState<Record<string, string>>(() => ({ ...before, ...initial }));
  const [history, setHistory] = useState(false);
  const { busy, error, run } = useSubmit();
  const formulas = tracker.fields.filter((f) => f.type === "formula");

  const save = () =>
    run(async () => {
      const data = Object.fromEntries(inputs.filter((f) => (row ? values[f.key] !== before[f.key] : values[f.key] !== "")).map((f) => [f.key, values[f.key]]));
      if (row && !Object.keys(data).length) return onClose();
      await api("/api/v1/trackers/rows", "POST", { trackerId: tracker.id, rows: [row ? { id: row.id, version: row.version, data } : { data }] });
      await onSaved();
      onClose();
    });

  return (
    <Drawer open onClose={onClose} title={row ? titleOf(tracker.fields, row.data, currency, links) : "New row"} subtitle={row?.updatedBy ? `Last changed by ${row.updatedBy}, ${formatWhen(row.updatedAt)}` : undefined}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        {inputs.map((f) => <FieldInput key={f.key} field={f} value={values[f.key]} disabled={!canEdit} links={links} people={people} onChange={(v) => setValues((all) => ({ ...all, [f.key]: v }))} />)}
        {row && formulas.length ? (
          <dl className="space-y-1 rounded-xl bg-[var(--surface-2)] p-3 text-sm">
            {formulas.map((f) => <div key={f.key} className="flex justify-between gap-3"><dt>{f.label} (calculated)</dt><dd className="font-medium">{show(f, row.data[f.key], currency, links)}</dd></div>)}
          </dl>
        ) : null}
        <FormError message={error} />
        {canEdit ? (
          <div className="flex flex-wrap gap-2">
            <SubmitButton busy={busy} className="btn btn-primary">{row ? "Save" : "Add row"}</SubmitButton>
            {row ? <button type="button" className="btn" disabled={busy} onClick={() => void run(async () => { await onDelete(row.id); onClose(); })}>Delete row</button> : null}
          </div>
        ) : null}
      </form>
      {row ? (
        <div className="mt-5 space-y-2">
          <h3 className="text-sm font-semibold">Files</h3>
          <Files key={row.id} collection="tracker_row" id={row.id} canAdd={canEdit} />
          <button type="button" className="btn btn-sm" aria-expanded={history} onClick={() => setHistory(!history)}>{history ? "Hide history" : "Show history"}</button>
          {history ? <History trackerId={tracker.id} rowId={row.id} /> : null}
        </div>
      ) : null}
    </Drawer>
  );
}
