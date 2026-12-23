"use client";

import { FormEvent, useState } from "react";
import { Field, FormError, SubmitButton, useSubmit } from "@/components/account/AccountShell";
import { LoadState, SelectField } from "@/components/admin/shared";
import { CheckList } from "@/components/commitments/fields";
import { useLoad } from "@/components/issues/shared";
import { Drawer } from "@/components/ui/Drawer";
import { useToast } from "@/components/ui/Toast";
import { api, WorkspacePayload } from "@/state/shared-sync";
import { Audience, Cadence, Purpose, purposeLabels, Question, Template } from "./shared";

const cadenceLabels: Record<Cadence, string> = { daily: "Every working day", weekly: "Every week", monthly: "Every month", quarterly: "Every quarter", annual: "Every year" };
const audienceLabels: Record<Audience, string> = { everyone: "All staff", heads: "Heads of department", unit: "One department", people: "Named people" };
const weekdays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function when(t: Template) {
  if (t.cadence === "daily") return `Every working day by ${t.dueTime}`;
  if (t.cadence === "weekly") return `Every ${weekdays[t.dueDay]} by ${t.dueTime}`;
  return `${cadenceLabels[t.cadence]}, day ${Math.max(t.dueDay, 1)}, by ${t.dueTime}`;
}

export function Setup({ templates, shared, reload }: { templates: Template[]; shared: WorkspacePayload; reload: () => Promise<void> }) {
  const defaults = useLoad<{ questions: Question[] }>("/api/v1/updates/templates");
  const [editing, setEditing] = useState<Template | "new" | null>(null);
  return (
    <div className="max-w-3xl space-y-3">
      {defaults.data ? (
        <button type="button" className="btn btn-primary" onClick={() => setEditing("new")}>New update</button>
      ) : (
        <LoadState error={defaults.error} retry={() => void defaults.reload()} />
      )}
      {templates.length ? (
        <ul className="space-y-2">
          {templates.map((t) => (
            <li key={t.id} className="card card-pad flex flex-wrap items-center gap-2">
              <div className="min-w-0 flex-1 basis-56">
                <p className="font-semibold [overflow-wrap:anywhere]">{t.name}</p>
                <p className="text-xs text-[var(--ink-3)]">{when(t)} · {audienceLabels[t.audience]} · {t.questions.length} {t.questions.length === 1 ? "question" : "questions"}</p>
              </div>
              <span className={t.active ? "chip chip-good" : "chip"}>{t.active ? "Active" : "Paused"}</span>
              <button type="button" className="btn btn-sm" disabled={!defaults.data} aria-label={`Edit ${t.name}`} onClick={() => setEditing(t)}>Edit</button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="card card-pad text-sm text-[var(--ink-3)]">No regular updates have been set up.</p>
      )}
      {editing && defaults.data ? (
        <TemplateForm
          key={editing === "new" ? "new" : editing.id}
          template={editing === "new" ? null : editing}
          defaults={defaults.data.questions}
          shared={shared}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            await reload();
            setEditing(null);
          }}
        />
      ) : null}
    </div>
  );
}

function TemplateForm({ template, defaults, shared, onClose, onSaved }: {
  template: Template | null; defaults: Question[]; shared: WorkspacePayload; onClose: () => void; onSaved: () => Promise<void>;
}) {
  const { pushToast } = useToast();
  const { busy, error, setError, run } = useSubmit();
  const [t, setT] = useState<Omit<Template, "id">>(
    () => template ?? { name: "", cadence: "weekly", dueDay: 5, dueTime: "16:00", openDays: 2, audience: "heads", unitId: null, people: [], questions: defaults, active: true },
  );
  const [openDays, setOpenDays] = useState(String(t.openDays));
  const set = (change: Partial<Template>) => setT((now) => ({ ...now, ...change }));
  const setQuestion = (key: string, change: Partial<Question>) => set({ questions: t.questions.map((q) => (q.key === key ? { ...q, ...change } : q)) });
  const move = (index: number) => {
    const questions = [...t.questions];
    [questions[index - 1], questions[index]] = [questions[index], questions[index - 1]];
    set({ questions });
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (!t.questions.length) return setError("Add at least one question.");
    if (t.audience === "people" && !t.people.length) return setError("Choose who should submit it.");
    void run(async () => {
      await api("/api/v1/updates/templates", "PUT", { ...t, id: template?.id, openDays: Number(openDays), dueDay: t.cadence === "daily" ? 0 : t.dueDay });
      pushToast("Saved");
      await onSaved();
    });
  };

  return (
    <Drawer open onClose={onClose} title={template ? "Edit update" : "New update"}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Name" required autoFocus maxLength={120} placeholder="Weekly department report" value={t.name} onChange={(e) => set({ name: e.target.value })} />
        <SelectField label="How often" value={t.cadence} onChange={(e) => {
          const cadence = e.target.value as Cadence;
          set({ cadence, dueDay: cadence === "weekly" ? 5 : cadence === "daily" ? 0 : 1 });
        }}>
          {Object.entries(cadenceLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </SelectField>
        <div className="grid grid-cols-2 gap-3">
          {t.cadence === "weekly" ? (
            <SelectField label="Due on" value={t.dueDay} onChange={(e) => set({ dueDay: Number(e.target.value) })}>
              {weekdays.map((day, i) => <option key={day} value={i}>{day}</option>)}
            </SelectField>
          ) : t.cadence === "daily" ? null : (
            <Field
              label="Day of the month"
              type="number"
              required
              min={1}
              max={31}
              hint={t.cadence === "quarterly" ? "In January, April, July and October." : t.cadence === "annual" ? "In January." : "Short months use their last day."}
              value={t.dueDay || ""}
              onChange={(e) => set({ dueDay: Number(e.target.value) })}
            />
          )}
          <Field label="Time" type="time" required value={t.dueTime} onChange={(e) => set({ dueTime: e.target.value })} />
        </div>
        <Field label="Ask this many days before it is due" type="number" required min={0} max={30} value={openDays} onChange={(e) => setOpenDays(e.target.value)} />
        <SelectField label="Who submits it" value={t.audience} onChange={(e) => set({ audience: e.target.value as Audience })}>
          {Object.entries(audienceLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </SelectField>
        {t.audience === "unit" ? (
          <SelectField label="Department" required value={t.unitId ?? ""} hint="Includes the teams below it." onChange={(e) => set({ unitId: e.target.value || null })}>
            <option value="">Choose a department</option>
            {shared.units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </SelectField>
        ) : null}
        {t.audience === "people" ? <CheckList legend="People" options={shared.members.map((m) => ({ id: m.id, label: m.name }))} value={t.people} onChange={(people) => set({ people })} /> : null}

        <fieldset className="space-y-3">
          <legend className="kicker mb-1">Questions</legend>
          {t.questions.map((q, i) => (
            <div key={q.key} role="group" aria-label={`Question ${i + 1}`} className="space-y-2 rounded-xl border border-[var(--line)] p-3">
              <Field label={`Question ${i + 1}`} required maxLength={200} value={q.label} onChange={(e) => setQuestion(q.key, { label: e.target.value })} />
              <SelectField label="What it is about" value={q.purpose} hint="Reports group answers by this." onChange={(e) => setQuestion(q.key, { purpose: e.target.value as Purpose })}>
                {Object.entries(purposeLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </SelectField>
              <div className="flex flex-wrap items-center gap-2">
                <label className="mr-auto flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={q.required} onChange={(e) => setQuestion(q.key, { required: e.target.checked })} />
                  Must be answered
                </label>
                <button type="button" className="btn btn-sm" disabled={i === 0} aria-label={`Move question ${i + 1} up`} onClick={() => move(i)}>Move up</button>
                <button type="button" className="btn btn-sm" aria-label={`Remove question ${i + 1}`} onClick={() => set({ questions: t.questions.filter((x) => x.key !== q.key) })}>Remove</button>
              </div>
            </div>
          ))}
          <button
            type="button"
            className="btn btn-sm"
            disabled={t.questions.length >= 30}
            onClick={() => set({ questions: [...t.questions, { key: `q_${Date.now().toString(36)}`, label: "", purpose: "other", required: false }] })}
          >
            Add a question
          </button>
        </fieldset>

        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={t.active} onChange={(e) => set({ active: e.target.checked })} />
          Active: ask for this update
        </label>
        <FormError message={error} />
        <div className="flex gap-2">
          <SubmitButton busy={busy} className="btn btn-primary">Save</SubmitButton>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
        </div>
      </form>
    </Drawer>
  );
}
