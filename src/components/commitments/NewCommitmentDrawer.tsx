"use client";

import { FormEvent, useState } from "react";
import { Field, FormError, SubmitButton, useSubmit } from "@/components/account/AccountShell";
import { SelectField } from "@/components/admin/shared";
import { Drawer } from "@/components/ui/Drawer";
import { useToast } from "@/components/ui/Toast";
import { scopeFor } from "@/server/permissions";
import { api, WorkspacePayload } from "@/state/shared-sync";
import { changedDetails, CheckList, DetailFields, detailsOf } from "./fields";
import { Commitment, isFinished } from "./shared";

export function NewCommitmentDrawer({ shared, all, onClose, onCreated }: { shared: WorkspacePayload; all: Commitment[]; onClose: () => void; onCreated: (ids: string[]) => Promise<void> }) {
  const { pushToast } = useToast();
  const { busy, error, setError, run } = useSubmit();
  const onlySelf = scopeFor(shared.member.permissions, "actions", "write") === "own";
  const [title, setTitle] = useState("");
  const [owners, setOwners] = useState<string[]>(onlySelf ? [shared.member.id] : []);
  const [dueDate, setDue] = useState("");
  const [department, setDepartment] = useState("");
  const [details, setDetails] = useState(() => detailsOf());
  const people = shared.members.map((m) => ({ id: m.id, label: m.id === shared.member.id ? `${m.name} (you)` : m.name }));
  const work = all.filter((c) => !isFinished(c)).map((c) => ({ id: c.id, label: `${c.ref} ${c.data.title ?? ""}` }));

  const create = (event: FormEvent) => {
    event.preventDefault();
    if (!owners.length) return setError("Choose who is responsible.");
    const extra = changedDetails(details, detailsOf());
    // The create request takes no empty values.
    for (const key of Object.keys(extra)) if (extra[key] === null) delete extra[key];
    void run(async () => {
      const { created } = await api<{ created: Array<{ id: string; ref: string }> }>("/api/v1/commitments", "POST", { ...extra, title, owners, dueDate, department });
      pushToast(created.length === 1 ? `Created ${created[0].ref}` : `Created ${created.length} commitments`);
      await onCreated(created.map((c) => c.id));
    });
  };

  return (
    <Drawer open onClose={onClose} title="New commitment">
      <form onSubmit={create} className="space-y-4">
        <Field label="Title" autoFocus required maxLength={300} autoComplete="off" value={title} onChange={(e) => setTitle(e.target.value)} />
        {onlySelf ? (
          <p className="text-sm text-[var(--ink-2)]">This will be assigned to you. Your role only allows your own commitments.</p>
        ) : (
          <CheckList legend="Owner" hint="Choosing several people creates one commitment for each of them." options={people} value={owners} onChange={setOwners} />
        )}
        <Field label="Due date" type="date" required value={dueDate} onChange={(e) => setDue(e.target.value)} />
        <details className="rounded-xl border border-[var(--line)] p-3">
          <summary className="cursor-pointer text-sm font-medium">More options</summary>
          <div className="mt-3 space-y-4">
            {shared.units.length ? (
              <SelectField label="Department" value={department} onChange={(e) => setDepartment(e.target.value)}>
                <option value="">The owner&apos;s department</option>
                {shared.units.map((u) => <option key={u.id} value={u.name}>{u.name}</option>)}
              </SelectField>
            ) : null}
            <DetailFields value={details} onChange={setDetails} agreed people={people} work={work} ownerIds={owners} />
          </div>
        </details>
        <FormError message={error} />
        <div className="flex gap-2">
          <SubmitButton busy={busy} className="btn btn-primary">{owners.length > 1 ? `Create ${owners.length} commitments` : "Create"}</SubmitButton>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
        </div>
      </form>
    </Drawer>
  );
}
