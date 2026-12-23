"use client";

import { FormEvent, ReactNode, useCallback, useEffect, useState } from "react";
import { Field, FormError, SubmitButton, useSubmit } from "@/components/account/AccountShell";
import { LoadState, SelectField } from "@/components/admin/shared";
import { useToast } from "@/components/ui/Toast";
import type { Policy, Severity } from "@/server/policy";
import { api } from "@/state/shared-sync";

interface PolicyData { policy: Policy; people: Array<{ id: string; name: string }> }
type Unit = "minutes" | "hours" | "days";
type Amount = { value: string; unit: Unit };
type Who = Policy["overdue"][number]["notify"][number];

const days: Array<[number, string]> = [[1, "Monday"], [2, "Tuesday"], [3, "Wednesday"], [4, "Thursday"], [5, "Friday"], [6, "Saturday"], [0, "Sunday"]];
const recipients: Array<[Who, string]> = [["owner", "Owner"], ["manager", "Manager"], ["department_head", "Head of department"], ["executive", "Executive contact"]];
const severities: Array<[Severity, string]> = [["P1", "Critical (P1)"], ["P2", "High (P2)"], ["P3", "Medium (P3)"], ["P4", "Low (P4)"]];
const contacts: Array<["executiveId" | "issueOwnerId" | "confidentialOwnerId", string, string]> = [
  ["executiveId", "Executive contact", "If you choose nobody, steps that go to the executive are not sent to anyone, unless the item names its own escalation contact."],
  ["issueOwnerId", "Default issue owner", "Gets an issue when no one else is chosen and its department has no head."],
  ["confidentialOwnerId", "Confidential report owner", "Gets confidential reports first, unless the report names them."],
];

const minutesOfDay = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
/** A day is 24 hours when every hour counts, and the working day when only working hours do. */
const dayLength = (clock: boolean, start: string, end: string) => (clock ? 1440 : Math.max(minutesOfDay(end) - minutesOfDay(start), 1));

function friendly(minutes: number, day: number): Amount {
  if (minutes % day === 0) return { value: String(minutes / day), unit: "days" };
  if (minutes % 60 === 0) return { value: String(minutes / 60), unit: "hours" };
  return { value: String(minutes), unit: "minutes" };
}
const toMinutes = (a: Amount, day: number) => Math.round(Number(a.value) * (a.unit === "days" ? day : a.unit === "hours" ? 60 : 1));

export function PolicyTab() {
  const [data, setData] = useState<PolicyData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const reload = useCallback(
    () =>
      api<PolicyData>("/api/v1/admin/policy").then(
        (next) => {
          setData(next);
          setVersion((v) => v + 1);
          setError(null);
        },
        (caught: Error) => setError(caught.message),
      ),
    [],
  );
  useEffect(() => {
    void reload();
  }, [reload]);
  if (!data) return <LoadState error={error} retry={() => void reload()} />;
  return (
    <div className="space-y-4">
      <FormError message={error} />
      {/* Remounts after saving, so the form always starts from what was stored. */}
      <PolicyForm key={version} data={data} reload={reload} />
    </div>
  );
}

function Group({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <fieldset className="card card-pad min-w-0 space-y-3">
      <legend className="float-left mb-1 w-full text-sm font-semibold">{title}</legend>
      {note ? <p className="clear-both text-xs text-[var(--ink-3)]">{note}</p> : null}
      <div className="clear-both space-y-3">{children}</div>
    </fieldset>
  );
}

function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className="flex items-center gap-1.5 text-sm">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

function PolicyForm({ data: { policy, people }, reload }: { data: PolicyData; reload: () => Promise<void> }) {
  const { busy, error, setError, run } = useSubmit();
  const { pushToast } = useToast();
  // Someone who has left cannot be saved again, so they show as nobody.
  const known = (id: string | null) => (id && people.some((p) => p.id === id) ? id : null);
  const [form, setForm] = useState(() => ({ ...policy, executiveId: known(policy.executiveId), issueOwnerId: known(policy.issueOwnerId), confidentialOwnerId: known(policy.confidentialOwnerId) }));
  const [holiday, setHoliday] = useState("");
  const [before, setBefore] = useState(policy.remindDaysBefore.join(", "));
  const [ackHours, setAckHours] = useState(String(policy.ackHours));
  const [steps, setSteps] = useState(() => policy.overdue.map((s, key) => ({ key, days: String(s.days), notify: s.notify })));
  const [sla, setSla] = useState(() => {
    const of = (s: Severity) => {
      const { ack, resolve, clock } = policy.sla[s];
      const day = dayLength(clock, policy.workStart, policy.workEnd);
      return { clock, ack: friendly(ack, day), resolve: friendly(resolve, day) };
    };
    return { P1: of("P1"), P2: of("P2"), P3: of("P3"), P4: of("P4") };
  });
  const set = (change: Partial<Policy>) => setForm((f) => ({ ...f, ...change }));
  const setStep = (key: number, change: Partial<(typeof steps)[number]>) => setSteps((all) => all.map((s) => (s.key === key ? { ...s, ...change } : s)));

  const addHoliday = () => {
    if (!holiday || form.holidays.includes(holiday)) return;
    set({ holidays: [...form.holidays, holiday].sort() });
    setHoliday("");
  };

  const save = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      if (!form.workdays.length) throw new Error("Choose at least one working day.");
      const remindDaysBefore = before.split(",").map((v) => v.trim()).filter(Boolean).map(Number);
      if (remindDaysBefore.length > 5 || remindDaysBefore.some((n) => !Number.isInteger(n) || n < 1 || n > 60)) throw new Error("Days before the deadline: up to 5 whole numbers from 1 to 60, separated by commas.");
      if (steps.some((s) => !s.notify.length)) throw new Error("Choose who is told at each overdue step.");
      const times = (s: Severity, name: string) => {
        const { clock, ack, resolve } = sla[s];
        const day = dayLength(clock, form.workStart, form.workEnd);
        const result = { clock, ack: toMinutes(ack, day), resolve: toMinutes(resolve, day) };
        if (result.ack < 5 || result.ack > 100_000) throw new Error(`${name}: the acknowledgement time must be between 5 and 100,000 minutes.`);
        if (result.resolve < 5 || result.resolve > 500_000) throw new Error(`${name}: the resolution time must be between 5 and 500,000 minutes.`);
        return result;
      };
      const next: Policy = {
        ...form,
        remindDaysBefore,
        ackHours: Number(ackHours),
        overdue: steps.map((s) => ({ days: Number(s.days), notify: s.notify })),
        sla: { P1: times("P1", "Critical"), P2: times("P2", "High"), P3: times("P3", "Medium"), P4: times("P4", "Low") },
      };
      await api("/api/v1/admin/policy", "PUT", next);
      pushToast("Reminder settings saved");
      await reload();
    });
  };

  return (
    <form onSubmit={save} onChange={() => setError(null)} className="max-w-3xl space-y-4">
      <Group title="Working time">
        <div role="group" aria-label="Working days" className="flex flex-wrap gap-x-4 gap-y-2">
          {days.map(([n, label]) => (
            <Check key={n} label={label} checked={form.workdays.includes(n)} onChange={(on) => set({ workdays: on ? [...form.workdays, n].sort() : form.workdays.filter((d) => d !== n) })} />
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Working day starts" type="time" required value={form.workStart} onChange={(e) => set({ workStart: e.target.value })} />
          <Field label="Working day ends" type="time" required value={form.workEnd} onChange={(e) => set({ workEnd: e.target.value })} />
        </div>
      </Group>

      <Group title="Holidays" note="Not counted as working days.">
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Holiday date" type="date" value={holiday} onChange={(e) => setHoliday(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addHoliday(); } }} />
          <button type="button" className="btn" disabled={!holiday || form.holidays.length >= 400} onClick={addHoliday}>Add holiday</button>
        </div>
        {form.holidays.length ? (
          <ul className="flex flex-wrap gap-1.5">
            {form.holidays.map((h) => (
              <li key={h}>
                <button type="button" className="btn btn-sm" aria-label={`Remove holiday ${h}`} onClick={() => set({ holidays: form.holidays.filter((d) => d !== h) })}>
                  {new Date(`${h}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })} <span aria-hidden>×</span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-[var(--ink-3)]">No holidays added.</p>
        )}
      </Group>

      <Group title="Reminders">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Earliest send time" type="time" required hint="Nothing that can wait is sent before this." value={form.sendFrom} onChange={(e) => set({ sendFrom: e.target.value })} />
          <Field label="Hours before a confirmation reminder" type="number" required min={1} max={720} value={ackHours} onChange={(e) => setAckHours(e.target.value)} />
          <Field label="Days before the deadline" inputMode="numeric" hint="Separate with commas, such as 3, 1." value={before} onChange={(e) => setBefore(e.target.value)} />
        </div>
        <Check label="Send a daily summary" checked={form.digest} onChange={(digest) => set({ digest })} />
        {form.digest ? <Field label="Daily summary time" type="time" required value={form.digestTime} onChange={(e) => set({ digestTime: e.target.value })} /> : null}
      </Group>

      <Group title="Overdue steps" note="Who is told after work has been overdue for a number of working days.">
        {steps.map((s, index) => (
          <div key={s.key} role="group" aria-label={`Overdue step ${index + 1}`} className="flex flex-wrap items-end gap-x-4 gap-y-2 border-b border-[var(--line)] pb-3">
            <div className="w-28">
              <Field label="Working days" type="number" required min={1} max={60} value={s.days} onChange={(e) => setStep(s.key, { days: e.target.value })} />
            </div>
            {recipients.map(([who, label]) => (
              <Check key={who} label={label} checked={s.notify.includes(who)} onChange={(on) => setStep(s.key, { notify: on ? [...s.notify, who] : s.notify.filter((w) => w !== who) })} />
            ))}
            <button type="button" className="btn btn-sm" aria-label={`Remove overdue step ${index + 1}`} onClick={() => setSteps(steps.filter((x) => x.key !== s.key))}>Remove</button>
          </div>
        ))}
        <button type="button" className="btn btn-sm" disabled={steps.length >= 6} onClick={() => setSteps([...steps, { key: Math.max(-1, ...steps.map((s) => s.key)) + 1, days: "", notify: ["owner"] }])}>Add step</button>
      </Group>

      <Group title="Contacts">
        {contacts.map(([key, label, hint]) => (
          <SelectField key={key} label={label} hint={hint} value={form[key] ?? ""} onChange={(e) => set({ [key]: e.target.value || null })}>
            <option value="">Nobody</option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </SelectField>
        ))}
      </Group>

      <Group title="Issue response times" note="New times apply to issues raised from now on. With working hours only, a day is one working day.">
        {severities.map(([s, name]) => (
          <div key={s} role="group" aria-label={name} className="space-y-2 border-b border-[var(--line)] pb-3 last:border-0">
            <h4 className="text-sm font-medium">{name}</h4>
            <div className="grid gap-3 sm:grid-cols-3">
              {(["ack", "resolve"] as const).map((part) => {
                const label = `${name}: ${part === "ack" ? "acknowledge within" : "resolve within"}`;
                const update = (change: Partial<Amount>) => setSla({ ...sla, [s]: { ...sla[s], [part]: { ...sla[s][part], ...change } } });
                return (
                  <fieldset key={part} className="min-w-0">
                    <legend className="mb-1 text-xs font-medium text-[var(--ink-2)]">{part === "ack" ? "Acknowledge within" : "Resolve within"}</legend>
                    <div className="flex gap-1.5">
                      <input type="number" className="input min-w-0" aria-label={label} required min={0} step="any" value={sla[s][part].value} onChange={(e) => update({ value: e.target.value })} />
                      <select className="input min-w-0" aria-label={`${label}, unit`} value={sla[s][part].unit} onChange={(e) => update({ unit: e.target.value as Unit })}>
                        <option value="minutes">minutes</option>
                        <option value="hours">hours</option>
                        <option value="days">{sla[s].clock ? "days" : "working days"}</option>
                      </select>
                    </div>
                  </fieldset>
                );
              })}
              <SelectField label="Time counted" value={sla[s].clock ? "clock" : "work"} onChange={(e) => setSla({ ...sla, [s]: { ...sla[s], clock: e.target.value === "clock" } })}>
                <option value="work">Working hours only</option>
                <option value="clock">Every hour</option>
              </SelectField>
            </div>
          </div>
        ))}
      </Group>

      <FormError message={error} />
      <SubmitButton busy={busy} className="btn btn-primary">Save reminder settings</SubmitButton>
    </form>
  );
}
