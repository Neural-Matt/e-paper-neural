"use client";

import { FormEvent, useState } from "react";
import { FormError, SubmitButton, useSubmit } from "@/components/account/AccountShell";
import { asInput, FieldInput } from "@/components/trackers/FieldInput";
import { todayIn } from "@/components/trackers/ui";
import { calculate, cleanValue, Row, TrackerField } from "@/lib/tracker";
import type { WorkspacePayload } from "@/state/shared-sync";
import { shown } from "./model";

/** Formula results for what has been typed so far. Anything missing stays blank. */
function preview(fields: TrackerField[], values: Record<string, string>, today: string): Row {
  try {
    const typed = Object.fromEntries(fields.filter((f) => f.type !== "formula").map((f) => [f.key, cleanValue(f, values[f.key]).value]));
    return calculate(fields, [typed], today)[0];
  } catch {
    return {};
  }
}

export function RequestForm({ fields, initial, currency, shared, submitLabel, onSubmit, onCancel }: {
  fields: TrackerField[]; initial?: Row; currency: string; shared: WorkspacePayload; submitLabel: string;
  onSubmit: (data: Record<string, string>) => Promise<void>; onCancel: () => void;
}) {
  const inputs = fields.filter((f) => f.type !== "formula");
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(inputs.map((f) => [f.key, asInput(initial?.[f.key])])));
  const { busy, error, run } = useSubmit();
  const worked = preview(fields, values, todayIn(shared.tenant.timezone));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!busy) void run(() => onSubmit(values));
  };
  return (
    <form onSubmit={submit} className="space-y-3">
      {fields.map((f) =>
        f.type === "formula" ? (
          <p key={f.key} className="flex flex-wrap justify-between gap-2 rounded-xl bg-[var(--surface-2)] px-3 py-2 text-sm" aria-live="polite">
            <span>{f.label} (calculated)</span>
            <span className="font-medium">{shown(f, worked[f.key], currency)}</span>
          </p>
        ) : (
          <FieldInput key={f.key} field={f} value={values[f.key] ?? ""} links={{}} people={shared.members.map((m) => m.name)} onChange={(v) => setValues((all) => ({ ...all, [f.key]: v }))} />
        ),
      )}
      <FormError message={error} />
      <div className="flex flex-wrap gap-2">
        <SubmitButton busy={busy} className="btn btn-primary">{submitLabel}</SubmitButton>
        <button type="button" className="btn" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}
