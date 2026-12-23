"use client";

import { FormEvent, useEffect, useState } from "react";
import { ArrowDown, ArrowUp, X } from "lucide-react";
import { Field, FormError, SubmitButton, useSubmit } from "@/components/account/AccountShell";
import { Role, SelectField } from "@/components/admin/shared";
import { TextArea, useLoad } from "@/components/issues/shared";
import { newKey, TrackerData, TrackerSummary } from "@/components/trackers/shared";
import { FilterValue, More } from "@/components/trackers/ui";
import { useToast } from "@/components/ui/Toast";
import type { CollectionKey } from "@/data/types";
import { Filter, isNumeric, TrackerField } from "@/lib/tracker";
import { defaultRoles } from "@/server/permissions";
import { api, WorkspacePayload } from "@/state/shared-sync";
import { Cadence, collectionLabels, Definition, Names, Priority, recordCollections, recordFields, roleName, Step, stepWords, storable, Trigger, triggerWords, Who } from "./model";

const typeLabels: Partial<Record<TrackerField["type"], string>> = {
  text: "Short text", long: "Long text", number: "Number", currency: "Money", percent: "Percentage", date: "Date", choice: "One of a list", yesno: "Yes or no", person: "Person", formula: "Calculation",
};
const blankStep = (type: Step["type"], asked: boolean): Step =>
  type === "approval" ? { type, name: "Approval", when: [], approvers: [{ kind: asked ? "head" : "owner" }], mode: "all", hours: 24, escalateTo: null }
  : type === "commitment" ? { type, name: "Commitment", when: [], title: "", owner: { kind: "owner" }, days: 7, priority: "Medium" }
  : { type, name: "Notify", when: [], people: [{ kind: "owner" }], message: "" };

export const blankDefinition = (currency: string): Definition => ({ name: "", description: "", fields: [], amountField: null, currency, trigger: { kind: "request" }, steps: [blankStep("approval", true)], active: true });

const encode = (w: Who) => ("id" in w ? `${w.kind}:${w.id}` : w.kind);
const decode = (v: string): Who => {
  const at = v.indexOf(":");
  return (at < 0 ? { kind: v } : { kind: v.slice(0, at), id: v.slice(at + 1) }) as Who;
};

interface Choices { shared: WorkspacePayload; roles: Array<{ key: string; name: string }>; fields: TrackerField[]; asked: boolean }

function WhoSelect({ label, value, onChange, choices, none }: { label: string; value: Who | null; onChange: (w: Who | null) => void; choices: Choices; none?: string }) {
  const { shared, roles, fields, asked } = choices;
  const named = fields.filter((f) => f.type === "person" || f.type === "text");
  return (
    <SelectField label={label} value={value ? encode(value) : ""} required={!none} onChange={(e) => onChange(e.target.value ? decode(e.target.value) : null)}>
      {none ? <option value="">{none}</option> : null}
      {asked ? (
        <optgroup label="From the request">
          <option value="requester">The person who asked</option>
          <option value="manager">Their line manager</option>
          <option value="head">Their department head</option>
        </optgroup>
      ) : null}
      <option value="executive">The executive contact</option>
      <option value="owner">Whoever last saved this workflow</option>
      {named.length ? <optgroup label="Named in">{named.map((f) => <option key={f.key} value={`field:${f.key}`}>{f.label || "Unnamed question"}</option>)}</optgroup> : null}
      <optgroup label="Everyone with a role">{roles.map((r) => <option key={r.key} value={`role:${r.key}`}>{r.name}</option>)}</optgroup>
      <optgroup label="A person">{shared.members.map((m) => <option key={m.id} value={`member:${m.id}`}>{m.name}</option>)}</optgroup>
    </SelectField>
  );
}

function WhoList({ label, value, onChange, choices }: { label: string; value: Who[]; onChange: (w: Who[]) => void; choices: Choices }) {
  return (
    <div className="space-y-2">
      {value.map((w, i) => (
        <div key={i} className="flex items-end gap-2">
          <div className="min-w-0 flex-1">
            <WhoSelect label={i ? `${label} ${i + 1}` : label} value={w} choices={choices} onChange={(next) => next && onChange(value.map((x, at) => (at === i ? next : x)))} />
          </div>
          {value.length > 1 ? <button type="button" className="btn btn-ghost p-2" aria-label={`Remove ${label.toLowerCase()} ${i + 1}`} onClick={() => onChange(value.filter((_, at) => at !== i))}><X className="h-4 w-4" aria-hidden /></button> : null}
        </div>
      ))}
      {value.length < 10 ? <button type="button" className="btn btn-sm" onClick={() => onChange([...value, { kind: "executive" }])}>Add another</button> : null}
    </div>
  );
}

function Conditions({ legend, fields, value, onChange }: { legend: string; fields: TrackerField[]; value: Filter[]; onChange: (next: Filter[]) => void }) {
  const set = (i: number, patch: Partial<Filter>) => onChange(value.map((f, at) => (at === i ? { ...f, ...patch } : f)));
  if (!fields.length) return null;
  return (
    <fieldset className="min-w-0 space-y-2">
      <legend className="mb-1 text-xs font-medium text-[var(--ink-2)]">{legend}</legend>
      {value.map((f, i) => (
        <div key={i} className="flex flex-wrap items-end gap-2 [&>div]:min-w-0 [&>div]:max-w-full">
          <SelectField label={i ? "And" : "When"} value={f.field} onChange={(e) => set(i, { field: e.target.value, value: "" })}>
            {fields.map((x) => <option key={x.key} value={x.key}>{x.label || "Unnamed question"}</option>)}
          </SelectField>
          <SelectField label="Test" value={f.op} onChange={(e) => set(i, { op: e.target.value as Filter["op"] })}>
            <option value="is">is</option><option value="is_not">is not</option><option value="above">is above or after</option><option value="below">is below or before</option><option value="blank">is blank</option><option value="not_blank">is not blank</option>
          </SelectField>
          {f.op !== "blank" && f.op !== "not_blank" ? <FilterValue field={fields.find((x) => x.key === f.field)} label="Value" value={f.value ?? ""} onChange={(v) => set(i, { value: v })} /> : null}
          <button type="button" className="btn btn-ghost p-2" aria-label={`Remove condition ${i + 1}`} onClick={() => onChange(value.filter((_, at) => at !== i))}><X className="h-4 w-4" aria-hidden /></button>
        </div>
      ))}
      {value.length < 10 ? <button type="button" className="btn btn-sm" onClick={() => onChange([...value, { field: fields[0].key, op: "is", value: "" }])}>Add a condition</button> : null}
    </fieldset>
  );
}

function Move({ label, index, count, onMove, onRemove }: { label: string; index: number; count: number; onMove: (to: number) => void; onRemove: () => void }) {
  return (
    <div className="flex gap-1">
      <button type="button" className="btn btn-ghost p-1.5" aria-label={`Move ${label} up`} disabled={index === 0} onClick={() => onMove(index - 1)}><ArrowUp className="h-4 w-4" aria-hidden /></button>
      <button type="button" className="btn btn-ghost p-1.5" aria-label={`Move ${label} down`} disabled={index === count - 1} onClick={() => onMove(index + 1)}><ArrowDown className="h-4 w-4" aria-hidden /></button>
      <button type="button" className="btn btn-ghost p-1.5" aria-label={`Remove ${label}`} onClick={onRemove}><X className="h-4 w-4" aria-hidden /></button>
    </div>
  );
}
function moved<T>(list: T[], from: number, to: number) {
  const next = [...list];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

export function Builder({ initial, shared, onClose, onSaved }: { initial: Definition; shared: WorkspacePayload; onClose: () => void; onSaved: () => Promise<void> }) {
  const [def, setDef] = useState<Definition>(initial);
  // Choice lists are typed as lines, so they are kept as typed until saving.
  const [lines, setLines] = useState<Record<string, string>>({});
  const [checked, setChecked] = useState<{ signature: string; matching: number } | null>(null);
  const { busy, error, setError, run } = useSubmit();
  const { pushToast } = useToast();
  const set = (patch: Partial<Definition>) => setDef((d) => ({ ...d, ...patch }));
  const trigger = def.trigger;
  const trackerId = trigger.kind === "tracker" ? trigger.trackerId : "";
  const trackers = useLoad<{ trackers: TrackerSummary[] }>(trigger.kind === "tracker" ? "/api/v1/trackers" : null);
  const tracker = useLoad<TrackerData>(trackerId ? `/api/v1/trackers?id=${encodeURIComponent(trackerId)}` : null);
  const permissions = shared.member.permissions;
  const mayListRoles = permissions.capabilities.some((c) => ["members.manage", "tenant.manage", "roles.manage", "audit.read"].includes(c));
  const admin = useLoad<{ roles: Role[] }>(mayListRoles ? "/api/v1/admin" : null);
  const roles = admin.data?.roles ?? defaultRoles;

  const trackerFields = tracker.data?.tracker.id === trackerId ? tracker.data.tracker.fields : initial.trigger.kind === "tracker" && initial.trigger.trackerId === trackerId ? initial.fields : [];
  const fields = trigger.kind === "request" ? def.fields : trigger.kind === "tracker" ? trackerFields : trigger.kind === "record" ? (recordFields[trigger.collection] ?? []) : [];
  const choices: Choices = { shared, roles, fields, asked: trigger.kind === "request" };
  const names: Names = { member: (id) => shared.members.find((m) => m.id === id)?.name ?? "someone no longer active", role: (key) => roles.find((r) => r.key === key)?.name ?? roleName(key) };
  const automatic = trigger.kind === "tracker" || trigger.kind === "record";

  /** What is sent. Automatic workflows carry the columns of their source, so requests show proper labels. */
  const body = (): Definition => {
    const source = trigger.kind === "request" ? def.fields.map((f) => (f.type === "choice" && lines[f.key] !== undefined ? { ...f, options: lines[f.key].split("\n").map((o) => o.trim()).filter(Boolean) } : f))
      : trigger.kind === "record" ? storable(fields) : fields.length > 50 ? fields.filter((f) => f.type !== "formula").slice(0, 50) : fields;
    const known = trigger.kind === "request" ? source : fields;
    return { ...def, fields: source, amountField: known.some((f) => f.key === def.amountField) ? def.amountField : null };
  };
  const signature = JSON.stringify([def.trigger, def.steps, def.fields]);
  const needsCheck = automatic && def.active && checked?.signature !== signature;

  const check = () => {
    if (busy) return;
    void run(async () => {
      const result = await api<{ matching: number }>("/api/v1/workflows", "POST", { workflow: body(), preview: true });
      setChecked({ signature, matching: result.matching });
    });
  };
  const save = (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (needsCheck) return check();
    void run(async () => {
      await api("/api/v1/workflows", "POST", { workflow: body() });
      pushToast("Workflow saved");
      await onSaved();
    });
  };

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, []);

  const setField = (i: number, patch: Partial<TrackerField>) => set({ fields: def.fields.map((f, at) => (at === i ? { ...f, ...patch } : f)) });
  const addField = () => set({ fields: [...def.fields, { key: newKey("question", def.fields.map((f) => f.key)), label: "", type: "text" }] });
  const setStep = (i: number, patch: Record<string, unknown>) => set({ steps: def.steps.map((s, at) => (at === i ? ({ ...s, ...patch } as Step) : s)) });
  const setTrigger = (kind: Trigger["kind"]) => {
    setError(null);
    // Conditions and "named in" people belong to the old source. Only a form has someone who asked.
    const keep = (w: Who): Who => (w.kind === "field" || (kind !== "request" && ["requester", "manager", "head"].includes(w.kind)) ? { kind: "owner" } : w);
    set({
      amountField: null,
      steps: def.steps.map((s): Step =>
        s.type === "approval" ? { ...s, when: [], approvers: s.approvers.map(keep), escalateTo: s.escalateTo && keep(s.escalateTo) }
        : s.type === "commitment" ? { ...s, when: [], owner: keep(s.owner) }
        : { ...s, when: [], people: s.people.map(keep) }),
      trigger: kind === "request" ? { kind } : kind === "schedule" ? { kind, cadence: "monthly", dueDay: 1 } : kind === "tracker" ? { kind, trackerId: "", when: [], daysPast: null } : { kind, collection: "receivables", when: [], daysPast: null },
    });
  };
  const dates = fields.filter((f) => f.type === "date");
  // A record field whose key is not saved with the workflow can only be quoted by its key.
  const quote = trigger.kind === "record" ? `You can include ${fields.map((f) => `[${storable([f]).length ? f.label : f.key}]`).join(", ")}.` : "Put a question or column name in square brackets to include its value.";

  return (
    <form onSubmit={save} className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-lg font-semibold">{def.id ? "Change workflow" : "New workflow"}</h3>
        <button type="button" className="btn btn-sm" onClick={() => { if (window.confirm("Close without saving?")) onClose(); }}>Back to workflows</button>
      </div>

      <section className="card card-pad space-y-3">
        <Field label="Name" required maxLength={120} value={def.name} onChange={(e) => set({ name: e.target.value })} />
        <SelectField label="Starts when" value={trigger.kind} onChange={(e) => setTrigger(e.target.value as Trigger["kind"])}>
          <option value="request">Someone fills in a form</option>
          <option value="tracker">A tracker row matches</option>
          <option value="record">A Titan record matches</option>
          <option value="schedule">On a schedule</option>
        </SelectField>

        {trigger.kind === "tracker" ? (
          <>
            <FormError message={trackers.error ?? tracker.error} />
            <SelectField label="Tracker" required value={trigger.trackerId} onChange={(e) => set({ trigger: { ...trigger, trackerId: e.target.value, when: [], daysPast: null } })}>
              <option value="">{trackers.data ? "Choose a tracker" : "Loading..."}</option>
              {trigger.trackerId && !trackers.data?.trackers.some((t) => t.id === trigger.trackerId) ? <option value={trigger.trackerId}>The current tracker</option> : null}
              {trackers.data?.trackers.filter((t) => !t.archivedAt).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </SelectField>
          </>
        ) : null}
        {trigger.kind === "record" ? (
          <SelectField label="Kind of record" value={trigger.collection} onChange={(e) => set({ amountField: null, trigger: { ...trigger, collection: e.target.value as CollectionKey, when: [], daysPast: null }, steps: def.steps.map((s) => ({ ...s, when: [] })) })}>
            {recordCollections.map((c) => <option key={c} value={c}>{collectionLabels[c]}</option>)}
          </SelectField>
        ) : null}
        {trigger.kind === "tracker" || trigger.kind === "record" ? (
          <>
            <Conditions legend="Which ones" fields={fields} value={trigger.when} onChange={(when) => set({ trigger: { ...trigger, when } })} />
            {dates.length ? (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <SelectField label="And a date is past (optional)" value={trigger.daysPast?.field ?? ""} onChange={(e) => set({ trigger: { ...trigger, daysPast: e.target.value ? { field: e.target.value, days: trigger.daysPast?.days ?? 0 } : null } })}>
                  <option value="">No date test</option>
                  {dates.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
                </SelectField>
                {trigger.daysPast ? <Field label="By more than this many days" type="number" required min={0} max={3650} value={trigger.daysPast.days} onChange={(e) => set({ trigger: { ...trigger, daysPast: { field: trigger.daysPast!.field, days: Number(e.target.value) } } })} /> : null}
              </div>
            ) : null}
          </>
        ) : null}
        {trigger.kind === "schedule" ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <SelectField label="How often" value={trigger.cadence} onChange={(e) => set({ trigger: { ...trigger, cadence: e.target.value as Cadence } })}>
              <option value="daily">Daily</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option><option value="quarterly">Quarterly</option><option value="annual">Yearly</option>
            </SelectField>
            {trigger.cadence !== "daily" ? (
              <Field label="Due day" type="number" required min={0} max={31} value={trigger.dueDay} onChange={(e) => set({ trigger: { ...trigger, dueDay: Number(e.target.value) } })}
                hint={trigger.cadence === "weekly" ? "1 is Monday, 5 is Friday." : "Day of the month the period ends on."} />
            ) : null}
          </div>
        ) : null}
        <More>
          <TextArea label="Description" maxLength={1000} rows={2} value={def.description} onChange={(e) => set({ description: e.target.value })} />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <SelectField label="Which value is the amount" value={def.amountField ?? ""} onChange={(e) => set({ amountField: e.target.value || null })} hint="Used for delegation limits.">
              <option value="">No amount</option>
              {fields.filter((f) => isNumeric(f.type) || f.type === "formula").map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
            </SelectField>
            <Field label="Currency" required maxLength={3} pattern="[A-Z]{3}" value={def.currency} onChange={(e) => set({ currency: e.target.value.toUpperCase() })} />
          </div>
        </More>
      </section>

      {trigger.kind === "request" ? (
        <section className="card card-pad space-y-3">
          <h4 className="text-sm font-semibold">Form questions</h4>
          {def.fields.map((f, i) => (
            <fieldset key={f.key} className="min-w-0 space-y-2 rounded-xl border border-[var(--line)] p-3">
              <legend className="flex items-center gap-2 px-1 text-xs font-semibold">Question {i + 1}</legend>
              <div className="flex justify-end"><Move label={`question ${i + 1}`} index={i} count={def.fields.length} onMove={(to) => set({ fields: moved(def.fields, i, to) })} onRemove={() => set({ fields: def.fields.filter((_, at) => at !== i) })} /></div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label="Question" required maxLength={100} value={f.label} onChange={(e) => setField(i, { label: e.target.value })} />
                <SelectField label="Answer type" value={f.type} onChange={(e) => setField(i, { type: e.target.value as TrackerField["type"], ...(e.target.value === "formula" && { required: false }) })}>
                  {Object.entries(typeLabels).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </SelectField>
              </div>
              {f.type === "choice" ? <TextArea label="Choices, one per line" required rows={3} value={lines[f.key] ?? (f.options ?? []).join("\n")} onChange={(e) => setLines((all) => ({ ...all, [f.key]: e.target.value }))} /> : null}
              {f.type === "formula" ? <Field label="Calculation" required maxLength={1000} hint="Use other questions in square brackets, such as [Quantity] * [Unit cost]." value={f.formula ?? ""} onChange={(e) => setField(i, { formula: e.target.value })} /> : (
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={Boolean(f.required)} onChange={(e) => setField(i, { required: e.target.checked })} />Must be answered</label>
              )}
            </fieldset>
          ))}
          {def.fields.length < 50 ? <button type="button" className="btn btn-sm" onClick={addField}>Add question</button> : null}
        </section>
      ) : null}

      <section className="card card-pad space-y-3">
        <h4 className="text-sm font-semibold">Steps, in order</h4>
        {def.steps.map((s, i) => (
          <fieldset key={i} className="min-w-0 space-y-3 rounded-xl border border-[var(--line)] p-3">
            <legend className="px-1 text-xs font-semibold">Step {i + 1}: {s.type === "approval" ? "Approval" : s.type === "commitment" ? "Create a commitment" : "Notify"}</legend>
            <div className="flex justify-end"><Move label={`step ${i + 1}`} index={i} count={def.steps.length} onMove={(to) => set({ steps: moved(def.steps, i, to) })} onRemove={() => set({ steps: def.steps.filter((_, at) => at !== i) })} /></div>
            <Field label="Step name" required maxLength={120} value={s.name} onChange={(e) => setStep(i, { name: e.target.value })} />
            {s.type === "approval" ? (
              <>
                <WhoList label="Approver" value={s.approvers} choices={choices} onChange={(approvers) => setStep(i, { approvers })} />
                {s.approvers.length > 1 || s.approvers[0]?.kind === "role" ? (
                  <SelectField label="How many must approve" value={s.mode} onChange={(e) => setStep(i, { mode: e.target.value })}>
                    <option value="all">All of them</option><option value="any">Any one of them</option>
                  </SelectField>
                ) : null}
              </>
            ) : s.type === "commitment" ? (
              <>
                <Field label="What has to be done" required maxLength={200} hint={quote} value={s.title} onChange={(e) => setStep(i, { title: e.target.value })} />
                <WhoSelect label="Who does it" value={s.owner} choices={choices} onChange={(who) => who && setStep(i, { owner: who })} />
                <Field label="Due this many days after" type="number" required min={0} max={365} value={s.days} onChange={(e) => setStep(i, { days: Number(e.target.value) })} />
              </>
            ) : (
              <>
                <WhoList label="Person to tell" value={s.people} choices={choices} onChange={(people) => setStep(i, { people })} />
                <Field label="Message" required maxLength={500} hint={quote} value={s.message} onChange={(e) => setStep(i, { message: e.target.value })} />
              </>
            )}
            <More>
              {s.type === "approval" ? (
                <>
                  <Field label="Late after this many working hours" type="number" required min={1} max={2000} value={s.hours} onChange={(e) => setStep(i, { hours: Number(e.target.value) })} />
                  <WhoSelect label="Tell this person when it is late" none="The approver's manager" value={s.escalateTo} choices={choices} onChange={(escalateTo) => setStep(i, { escalateTo })} />
                </>
              ) : s.type === "commitment" ? (
                <SelectField label="Priority" value={s.priority} onChange={(e) => setStep(i, { priority: e.target.value as Priority })}>
                  {["Low", "Medium", "High", "Critical"].map((p) => <option key={p}>{p}</option>)}
                </SelectField>
              ) : null}
              <Conditions legend="Only do this step if" fields={fields} value={s.when} onChange={(when) => setStep(i, { when })} />
              {!fields.length ? <p className="text-xs text-[var(--ink-3)]">There is nothing to set conditions on.</p> : null}
            </More>
          </fieldset>
        ))}
        {def.steps.length < 20 ? (
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-sm" onClick={() => set({ steps: [...def.steps, blankStep("approval", trigger.kind === "request")] })}>Add approval</button>
            <button type="button" className="btn btn-sm" onClick={() => set({ steps: [...def.steps, blankStep("commitment", trigger.kind === "request")] })}>Add commitment</button>
            <button type="button" className="btn btn-sm" onClick={() => set({ steps: [...def.steps, blankStep("notify", trigger.kind === "request")] })}>Add notification</button>
          </div>
        ) : null}
      </section>

      <section className="card card-pad space-y-2" aria-label="Summary">
        <h4 className="text-sm font-semibold">In plain words</h4>
        <p className="text-sm [overflow-wrap:anywhere]">{triggerWords(trigger, fields, trackers.data?.trackers.find((t) => t.id === trackerId)?.name)}</p>
        <ol className="list-decimal space-y-1 pl-5 text-sm [overflow-wrap:anywhere]">
          {def.steps.map((s, i) => <li key={i}>{stepWords(s, fields, names)}</li>)}
        </ol>
        {trigger.kind !== "request" ? <p className="text-xs text-[var(--ink-3)]">Automatic steps run with the access of whoever last saved this workflow. Saving makes that you.</p> : null}
        {def.steps.some((s) => s.type === "approval" && s.approvers.some((a) => a.kind === "executive")) ? <p className="text-xs text-[var(--ink-3)]">The executive contact is set in Administration. Without one, those requests stop and need attention.</p> : null}
      </section>

      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={def.active} onChange={(e) => set({ active: e.target.checked })} />Switched on</label>
      {checked && checked.signature === signature ? <p role="status" className="text-sm">{checked.matching} {checked.matching === 1 ? "row matches" : "rows match"} now. Each one starts this once only; a large number is worked through over several runs.</p> : null}
      <FormError message={error} />
      <div className="flex flex-wrap gap-2">
        {automatic ? <button type="button" className="btn" disabled={busy} onClick={check}>Check what it would start on</button> : null}
        <SubmitButton busy={busy} className="btn btn-primary">{needsCheck ? "Check before saving" : def.active ? "Save and switch on" : "Save"}</SubmitButton>
      </div>
    </form>
  );
}
