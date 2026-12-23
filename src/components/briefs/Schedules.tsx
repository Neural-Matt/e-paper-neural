"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Field, FormError, SubmitButton, useSubmit } from "@/components/account/AccountShell";
import { SelectField } from "@/components/admin/shared";
import { CheckList } from "@/components/commitments/fields";
import { departmentsOf } from "@/components/kpis/shared";
import { Drawer } from "@/components/ui/Drawer";
import { api, WorkspacePayload } from "@/state/shared-sync";
import { Cadence, cadenceLabels, Schedule, scheduleWhen, sectionLabels, weekdays } from "./shared";

const bodyOf = (s: Omit<Schedule, "canEdit" | "id"> & { id?: string }) => ({ id: s.id, name: s.name, cadence: s.cadence, dueDay: s.dueDay, time: s.time, recipients: s.recipients, sections: s.sections, department: s.department, active: s.active });

function ScheduleForm({ schedule, shared, onClose, onSaved }: { schedule: Schedule | null; shared: WorkspacePayload; onClose: () => void; onSaved: () => Promise<void> }) {
  const manage = shared.member.permissions.capabilities.includes("updates.manage");
  const known = new Set(shared.members.map((m) => m.id));
  const gone = schedule ? schedule.recipients.filter((id) => !known.has(id)).length : 0;
  const [v, setValues] = useState(() => ({
    name: schedule?.name ?? "", cadence: (schedule?.cadence ?? "weekly") as Cadence, dueDay: String(schedule?.dueDay ?? 1), time: schedule?.time ?? "06:30",
    recipients: manage ? (schedule ? schedule.recipients.filter((id) => known.has(id)) : [shared.member.id]) : [shared.member.id],
    sections: schedule?.sections ?? [], department: schedule?.department ?? "",
  }));
  const set = (patch: Partial<typeof v>) => setValues((now) => ({ ...now, ...patch }));
  const { busy, error, run } = useSubmit();
  const departments = [...new Set([...departmentsOf(shared), v.department].filter(Boolean))];
  const save = () =>
    run(async () => {
      if (!v.recipients.length) throw new Error("Choose at least one person to receive it.");
      await api("/api/v1/briefs", "POST", bodyOf({ ...v, id: schedule?.id, dueDay: v.cadence === "daily" ? 0 : Number(v.dueDay), department: v.department || null, active: schedule?.active ?? true }));
      await onSaved();
    });
  return (
    <Drawer open onClose={onClose} title={schedule ? "Edit schedule" : "New schedule"}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <Field label="Name" required maxLength={120} value={v.name} onChange={(e) => set({ name: e.target.value })} />
        <SelectField label="How often" value={v.cadence} onChange={(e) => { const cadence = e.target.value as Cadence; set({ cadence, dueDay: "1" }); }}>
          {Object.entries(cadenceLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </SelectField>
        <div className="grid grid-cols-2 gap-3">
          {v.cadence === "weekly" ? (
            <SelectField label="Day of the week" value={v.dueDay} onChange={(e) => set({ dueDay: e.target.value })}>
              {weekdays.map((day, i) => <option key={day} value={i}>{day}</option>)}
            </SelectField>
          ) : v.cadence === "daily" ? null : (
            <Field label="Day of the month" type="number" required min={1} max={31} value={v.dueDay} onChange={(e) => set({ dueDay: e.target.value })}
              hint={v.cadence === "quarterly" ? "In January, April, July and October." : v.cadence === "annual" ? "In January." : "Short months use their last day."} />
          )}
          <Field label="Time" type="time" required hint="Your organisation's time." value={v.time} onChange={(e) => set({ time: e.target.value })} />
        </div>
        {manage ? (
          <CheckList legend="Who receives it" hint="Each person gets their own edition, built from what they can open." options={shared.members.map((m) => ({ id: m.id, label: m.name }))} value={v.recipients} onChange={(recipients) => set({ recipients })} />
        ) : (
          <p className="text-sm text-[var(--ink-2)]">This brief is for you only.</p>
        )}
        {manage && gone ? <p className="text-xs text-[var(--warn-ink)]">{gone === 1 ? "1 person is" : `${gone} people are`} no longer listed. Saving removes them.</p> : null}
        <CheckList legend="Sections" hint="Tick none to include every section." options={Object.entries(sectionLabels).map(([id, label]) => ({ id, label }))} value={v.sections} onChange={(sections) => set({ sections })} />
        <SelectField label="Department" value={v.department} onChange={(e) => set({ department: e.target.value })}>
          <option value="">Whole organisation</option>
          {departments.map((d) => <option key={d}>{d}</option>)}
        </SelectField>
        <FormError message={error} />
        <SubmitButton busy={busy} className="btn btn-primary">{schedule ? "Save schedule" : "Create schedule"}</SubmitButton>
      </form>
    </Drawer>
  );
}

function ScheduleCard({ schedule: s, shared, reload, onEdit }: { schedule: Schedule; shared: WorkspacePayload; reload: () => Promise<void>; onEdit: () => void }) {
  const router = useRouter();
  const { busy, error, run } = useSubmit();
  const [note, setNote] = useState("");
  const recipient = s.recipients.includes(shared.member.id);
  const names = s.recipients.map((id) => shared.members.find((m) => m.id === id)?.name ?? "someone not listed to you");
  const toggle = () => run(async () => { await api("/api/v1/briefs", "POST", bodyOf({ ...s, active: !s.active })); await reload(); });
  const make = () =>
    run(async () => {
      setNote("");
      const { id } = await api<{ id: string | null }>("/api/v1/briefs", "PATCH", { action: "make", scheduleId: s.id });
      if (id) router.push(`/briefs?id=${encodeURIComponent(id)}`);
      else setNote("No brief was made. Try again shortly.");
    });
  return (
    <li className="card card-pad min-w-0 space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="mr-auto break-words font-semibold">{s.name}</h3>
        <span className={s.active ? "chip chip-good" : "chip"}>{s.active ? "Active" : "Paused"}</span>
      </div>
      <p className="text-sm text-[var(--ink-2)]">{scheduleWhen(s)}</p>
      <p className="break-words text-xs text-[var(--ink-3)]">For {names.join(", ")}</p>
      <p className="break-words text-xs text-[var(--ink-3)]">{s.department ?? "Whole organisation"} · {s.sections.length ? s.sections.map((k) => sectionLabels[k] ?? k).join(", ") : "Every section"}</p>
      <div className="flex flex-wrap gap-2">
        {recipient ? <button type="button" className="btn btn-sm" disabled={busy} onClick={() => void make()}>Make one now</button> : null}
        {s.canEdit ? <button type="button" className="btn btn-sm" disabled={busy} onClick={onEdit}>Edit</button> : null}
        {s.canEdit ? <button type="button" className="btn btn-sm" disabled={busy} onClick={() => void toggle()}>{s.active ? "Pause" : "Resume"}</button> : null}
      </div>
      {recipient ? <p className="text-xs text-[var(--ink-3)]">If today&apos;s brief already exists, Make one now opens it. It does not rebuild it.</p> : null}
      {note ? <p role="status" className="text-sm">{note}</p> : null}
      <FormError message={error} />
    </li>
  );
}

export function Schedules({ schedules, shared, reload }: { schedules: Schedule[]; shared: WorkspacePayload; reload: () => Promise<void> }) {
  const [editing, setEditing] = useState<Schedule | "new" | null>(null);
  return (
    <div className="max-w-3xl space-y-3">
      <button type="button" className="btn btn-primary" onClick={() => setEditing("new")}>New schedule</button>
      {!schedules.length ? <p className="card card-pad text-sm text-[var(--ink-3)]">No schedules yet.</p> : null}
      <ul className="space-y-2">
        {schedules.map((s) => <ScheduleCard key={s.id} schedule={s} shared={shared} reload={reload} onEdit={() => setEditing(s)} />)}
      </ul>
      {editing ? <ScheduleForm schedule={editing === "new" ? null : editing} shared={shared} onClose={() => setEditing(null)} onSaved={async () => { await reload(); setEditing(null); }} /> : null}
    </div>
  );
}
