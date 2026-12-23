"use client";

import { FormEvent, useState } from "react";
import { Field, FormError, SubmitButton, useSubmit } from "@/components/account/AccountShell";
import { SelectField } from "@/components/admin/shared";
import { CheckList } from "@/components/commitments/fields";
import { Drawer } from "@/components/ui/Drawer";
import { api, WorkspacePayload } from "@/state/shared-sync";
import { kindLabels } from "./shared";

export function NewConversation({ shared, onClose, onStarted }: { shared: WorkspacePayload; onClose: () => void; onStarted: (id: string) => Promise<void> }) {
  const { busy, error, setError, run } = useSubmit();
  const [kind, setKind] = useState<keyof typeof kindLabels>("direct");
  const [member, setMember] = useState("");
  const [members, setMembers] = useState<string[]>([]);
  const [name, setName] = useState("");
  const [topic, setTopic] = useState("");
  const [open, setOpen] = useState(true);
  const others = shared.members.filter((m) => m.id !== shared.member.id);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (kind === "group" && !members.length) return setError("Choose who to include.");
    const body = kind === "direct" ? { kind, member } : kind === "group" ? { kind, name, members } : { kind, name, topic, open, members };
    void run(async () => {
      const { id } = await api<{ id: string }>("/api/v1/conversations", "POST", body);
      await onStarted(id);
    });
  };

  return (
    <Drawer open onClose={onClose} title="New conversation">
      <form onSubmit={submit} className="space-y-4">
        <SelectField label="Type" autoFocus value={kind} onChange={(e) => { setKind(e.target.value as keyof typeof kindLabels); setError(null); }}>
          {Object.entries(kindLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </SelectField>
        {kind === "direct" ? (
          <SelectField label="Person" required value={member} onChange={(e) => setMember(e.target.value)}>
            <option value="">Choose a person</option>
            {others.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </SelectField>
        ) : (
          <>
            <Field label={kind === "group" ? "Name (optional)" : "Channel name"} required={kind === "channel"} maxLength={kind === "group" ? 100 : 80} value={name} onChange={(e) => setName(e.target.value)} />
            {kind === "channel" ? (
              <>
                <Field label="Topic (optional)" maxLength={300} value={topic} onChange={(e) => setTopic(e.target.value)} />
                <label className="flex items-start gap-2 text-sm">
                  <input type="checkbox" className="mt-1" checked={open} onChange={(e) => setOpen(e.target.checked)} />
                  <span>Open channel<span className="block text-xs text-[var(--ink-3)]">{open ? "Staff can find and join it." : "Only people added by an owner can see it."}</span></span>
                </label>
              </>
            ) : null}
            <CheckList legend="People" options={others.map((m) => ({ id: m.id, label: m.name }))} value={members} onChange={setMembers} />
          </>
        )}
        <FormError message={error} />
        <div className="flex gap-2">
          <SubmitButton busy={busy} className="btn btn-primary">Start</SubmitButton>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
        </div>
      </form>
    </Drawer>
  );
}
