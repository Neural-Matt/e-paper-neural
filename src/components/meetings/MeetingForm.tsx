"use client";

import { FormEvent, useState } from "react";
import { Field, FormError, SubmitButton, useSubmit } from "@/components/account/AccountShell";
import { SelectField } from "@/components/admin/shared";
import { CheckList } from "@/components/commitments/fields";
import { More, todayIn } from "@/components/trackers/ui";
import { Drawer } from "@/components/ui/Drawer";
import { useToast } from "@/components/ui/Toast";
import { instant, timeIn } from "@/server/policy";
import { api, WorkspacePayload } from "@/state/shared-sync";
import { dayIn, kinds, MeetingDetail, Repeat } from "./model";

/** Arranges a meeting, or changes one that has not yet been held. */
export function MeetingForm({ current, shared, onClose, onSaved }: { current?: MeetingDetail; shared: WorkspacePayload; onClose: () => void; onSaved: (id: string) => Promise<void> }) {
  const zone = shared.tenant.timezone;
  const m = current?.meeting;
  const me = shared.member.id;
  const [form, setForm] = useState(() => ({
    title: m?.title ?? "", people: current?.people.map((p) => p.id).filter((id) => id !== me) ?? [], date: m ? dayIn(m.starts_at, zone) : "", time: m ? timeIn(zone, new Date(m.starts_at)) : "09:00",
    approverId: m?.approver_id ?? "", minutes: String(m?.minutes ?? 60), place: m?.place ?? "", kind: m?.kind ?? "other", repeat: m?.repeat ?? "",
  }));
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  const { busy, error, run } = useSubmit();
  const { pushToast } = useToast();
  const others = shared.members.filter((p) => p.id !== me);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    void run(async () => {
      const { id } = await api<{ id: string }>("/api/v1/meetings", "POST", {
        ...(m && { id: m.id, version: m.version, agenda: m.agenda }),
        title: form.title, people: form.people, startsAt: instant(form.date, form.time, zone).toISOString(), approverId: form.approverId || null,
        minutes: Number(form.minutes), place: form.place, kind: form.kind, repeat: (form.repeat || null) as Repeat | null,
      });
      pushToast(m ? "Meeting saved" : "Meeting arranged");
      await onSaved(id);
    });
  };

  return (
    <Drawer open onClose={onClose} title={m ? "Change meeting" : "Arrange a meeting"}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Title" autoFocus required maxLength={200} value={form.title} onChange={(e) => set({ title: e.target.value })} />
        <CheckList legend="People" hint="You are included." options={others.map((p) => ({ id: p.id, label: p.name }))} value={form.people} onChange={(people) => set({ people })} />
        <div className="grid grid-cols-2 gap-3">
          <Field label="Date" type="date" required min={m ? undefined : todayIn(zone)} value={form.date} onChange={(e) => set({ date: e.target.value })} />
          <Field label="Time" type="time" required value={form.time} onChange={(e) => set({ time: e.target.value })} hint={zone} />
        </div>
        <SelectField label="Who approves the minutes" value={form.approverId} onChange={(e) => set({ approverId: e.target.value })} hint="They can see the meeting. It cannot be you.">
          <option value="">Choose later</option>
          {others.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </SelectField>
        <More open={Boolean(m)}>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Length (minutes)" type="number" required min={5} max={1440} value={form.minutes} onChange={(e) => set({ minutes: e.target.value })} />
            <SelectField label="Repeats" value={form.repeat} onChange={(e) => set({ repeat: e.target.value })}>
              <option value="">Does not repeat</option><option value="daily">Daily</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option><option value="quarterly">Quarterly</option>
            </SelectField>
          </div>
          <Field label="Place or link" maxLength={500} value={form.place} onChange={(e) => set({ place: e.target.value })} />
          <SelectField label="Type of meeting" value={form.kind} onChange={(e) => set({ kind: e.target.value })}>
            {kinds.map((k) => <option key={k} value={k}>{k[0].toUpperCase() + k.slice(1)}</option>)}
          </SelectField>
        </More>
        <FormError message={error} />
        <div className="flex gap-2">
          <SubmitButton busy={busy} className="btn btn-primary">{m ? "Save" : "Arrange"}</SubmitButton>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
        </div>
      </form>
    </Drawer>
  );
}
