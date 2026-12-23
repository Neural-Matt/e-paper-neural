"use client";

import { FormEvent, useState } from "react";
import { Plus } from "lucide-react";
import { Field, FormError, SubmitButton, useSubmit } from "@/components/account/AccountShell";
import { indented, SelectField, TableCard, TabProps, Unit, unitTree, UnitType, unitTypeLabels } from "@/components/admin/shared";
import { Drawer } from "@/components/ui/Drawer";
import { useToast } from "@/components/ui/Toast";
import { useDemoStore } from "@/state/demo-store";
import { api } from "@/state/shared-sync";

const cell = "px-4 py-2.5 text-[var(--ink-2)]";
type Editing = { unit: Unit | null; parentId: string };

export function DepartmentsTab({ data, reload }: TabProps) {
  const { pushToast } = useToast();
  const { busy, error, run } = useSubmit();
  const [editing, setEditing] = useState<Editing | null>(null);
  const root = data.units.find((u) => u.type === "group");

  const remove = (unit: Unit) => {
    if (!window.confirm(`Delete ${unit.name}? This cannot be undone. It only works when it holds no other units, people or records.`)) return;
    void run(async () => {
      await api("/api/v1/admin/units", "DELETE", { id: unit.id });
      pushToast("Department deleted");
      await reload();
    });
  };

  return (
    <div className="space-y-5">
      <FormError message={error} />
      <TableCard
        title="Departments"
        description="Department access covers a person's own unit and everything below it."
        head={["Name", "Type", "People", "Actions"]}
        action={
          <button type="button" className="btn btn-sm btn-primary" disabled={!root} onClick={() => root && setEditing({ unit: null, parentId: root.id })}>
            <Plus className="h-3.5 w-3.5" aria-hidden /> Add department
          </button>
        }
      >
        {unitTree(data.units).map(({ unit, depth }) => (
          <tr key={unit.id} className="border-t border-[var(--line)] row-hover">
            <th scope="row" className="px-4 py-2.5 font-medium">
              <span className="block whitespace-nowrap" style={{ paddingLeft: `${depth * 1.25}rem` }}>{unit.name}</span>
            </th>
            <td className={cell}>{unitTypeLabels[unit.type]}</td>
            <td className={`${cell} tabular-nums`}>{unit.members}</td>
            <td className={cell}>
              {unit.type === "group" ? (
                <span className="text-xs text-[var(--ink-3)]">Named under Organisation</span>
              ) : (
                <div className="flex gap-1.5">
                  <button type="button" className="btn btn-sm" aria-label={`Edit ${unit.name}`} disabled={busy} onClick={() => setEditing({ unit, parentId: unit.parentId ?? "" })}>Edit</button>
                  <button type="button" className="btn btn-sm" aria-label={`Add under ${unit.name}`} disabled={busy} onClick={() => setEditing({ unit: null, parentId: unit.id })}>Add under</button>
                  <button type="button" className="btn btn-sm text-[var(--critical-ink)]" aria-label={`Delete ${unit.name}`} disabled={busy} onClick={() => remove(unit)}>Delete</button>
                </div>
              )}
            </td>
          </tr>
        ))}
      </TableCard>
      {data.units.length <= 1 ? <p className="text-sm text-[var(--ink-3)]">No departments yet. Add one to group people and their records.</p> : null}
      {editing ? <UnitDrawer editing={editing} data={data} reload={reload} onClose={() => setEditing(null)} /> : null}
    </div>
  );
}

function UnitDrawer({ editing: { unit, parentId: initialParent }, data, reload, onClose }: TabProps & { editing: Editing; onClose: () => void }) {
  const { pushToast } = useToast();
  const { busy, error, run } = useSubmit();
  const [name, setName] = useState(unit?.name ?? "");
  const [type, setType] = useState<UnitType>(unit?.type ?? "department");
  const [parentId, setParent] = useState(initialParent);
  const [headId, setHead] = useState(unit?.headId ?? "");
  const { shared } = useDemoStore();
  // The administration data names people only for those who manage members.
  const people = data.members.length ? data.members.filter((m) => m.status === "active") : (shared?.members ?? []);

  // A unit cannot move inside itself or anything below it.
  const inside = new Set(unit ? [unit.id] : []);
  // Tree order lists parents before their children, so one pass is enough.
  for (const { unit: u } of unitTree(data.units)) if (u.parentId && inside.has(u.parentId)) inside.add(u.id);

  const save = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      // Sent only when changed, so an untouched head is kept.
      await api("/api/v1/admin/units", "PUT", { id: unit?.id, name, type, parentId, headId: headId === (unit?.headId ?? "") ? undefined : headId || null });
      pushToast(unit ? "Department saved" : "Department added");
      await reload();
      onClose();
    });
  };

  return (
    <Drawer open onClose={onClose} title={unit ? `Edit ${unit.name}` : "Add department"}>
      <form onSubmit={save} className="space-y-4">
        <Field label="Name" autoFocus autoComplete="off" maxLength={100} required value={name} hint={unit ? "Records filed under the old name move to the new one." : undefined} onChange={(e) => setName(e.target.value)} />
        <SelectField label="Type" value={type} onChange={(e) => setType(e.target.value as UnitType)}>
          {(Object.keys(unitTypeLabels) as UnitType[])
            .filter((t) => t !== "group")
            .map((t) => (
              <option key={t} value={t}>{unitTypeLabels[t]}</option>
            ))}
        </SelectField>
        <SelectField label="Sits under" required value={parentId} onChange={(e) => setParent(e.target.value)}>
          {unitTree(data.units)
            .filter(({ unit: u }) => !inside.has(u.id))
            .map(({ unit: u, depth }) => (
              <option key={u.id} value={u.id}>{indented(u.name, depth)}</option>
            ))}
        </SelectField>
        <SelectField label="Head" hint="Gets issues raised for this department." value={headId} onChange={(e) => setHead(e.target.value)}>
          <option value="">No head chosen</option>
          {headId && !people.some((m) => m.id === headId) ? <option value={headId}>Current head (not listed)</option> : null}
          {people.map((m) => (
            <option key={m.id} value={m.id}>{m.name}</option>
          ))}
        </SelectField>
        <FormError message={error} />
        <div className="flex gap-2">
          <SubmitButton busy={busy} className="btn btn-primary">{unit ? "Save" : "Add"}</SubmitButton>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
        </div>
      </form>
    </Drawer>
  );
}
