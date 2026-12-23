"use client";

import { FormEvent, useState } from "react";
import { Field, FormError, SubmitButton, useSubmit } from "@/components/account/AccountShell";
import { SelectField } from "@/components/admin/shared";
import { Drawer } from "@/components/ui/Drawer";
import { useToast } from "@/components/ui/Toast";
import { api, WorkspacePayload } from "@/state/shared-sync";
import { Conversation, conversationName, kindLabels } from "./shared";

/** People and settings, offering only what the server allows. */
export function ConversationDetails({ c, shared, onClose, onChanged, onLeft }: {
  c: Conversation; shared: WorkspacePayload; onClose: () => void; onChanged: () => Promise<void>; onLeft: () => Promise<void>;
}) {
  const { pushToast } = useToast();
  const { busy, error, run } = useSubmit();
  const [person, setPerson] = useState("");
  const [name, setName] = useState(c.name);
  const [topic, setTopic] = useState(c.topic);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const me = shared.member.id;
  const members = c.members ?? [];
  const direct = c.kind === "direct";
  const mayAdd = !direct && (c.open || c.isOwner);
  const others = shared.members.filter((m) => !members.some((x) => x.id === m.id));

  const change = (action: string, done: string, extra: object = {}, after = onChanged) => {
    if (busy) return;
    void run(async () => {
      await api("/api/v1/conversations", "PATCH", { id: c.id, action, ...extra });
      pushToast(done);
      setPerson("");
      await after();
    });
  };

  return (
    <Drawer open onClose={onClose} title={conversationName(c, me)} subtitle={`${kindLabels[c.kind]}${c.kind === "channel" ? (c.open ? ", open" : ", private") : ""}`}>
      <div className="space-y-5">
        <FormError message={error} />
        <section className="space-y-2">
          <h3 className="kicker">People ({members.length})</h3>
          <ul className="space-y-1">
            {members.map((m) => (
              <li key={m.id} className="flex items-center justify-between gap-2 text-sm">
                <span className="min-w-0 break-words">{m.name}{m.id === me ? " (you)" : ""}</span>
                {c.isOwner && !direct && m.id !== me ? (
                  <button type="button" className="btn btn-sm" disabled={busy} aria-label={`Remove ${m.name}`} onClick={() => change("remove", `${m.name} removed`, { member: m.id })}>Remove</button>
                ) : null}
              </li>
            ))}
          </ul>
          {mayAdd && others.length ? (
            <form
              onSubmit={(e: FormEvent) => {
                e.preventDefault();
                change("add", "Added", { member: person });
              }}
              className="space-y-2"
            >
              <SelectField label="Add a person" required value={person} hint="They will be able to read earlier messages." onChange={(e) => setPerson(e.target.value)}>
                <option value="">Choose a person</option>
                {others.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </SelectField>
              <SubmitButton busy={busy} className="btn btn-sm">Add</SubmitButton>
            </form>
          ) : null}
        </section>

        {c.isOwner && !direct ? (
          <form
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              change("rename", "Saved", { name, topic });
            }}
            className="space-y-2"
          >
            <h3 className="kicker">Name</h3>
            <Field label="Name" required maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />
            <Field label="Topic (optional)" maxLength={300} value={topic} onChange={(e) => setTopic(e.target.value)} />
            <SubmitButton busy={busy} className="btn btn-sm">Save name</SubmitButton>
          </form>
        ) : null}

        <section className="flex flex-wrap gap-2">
          <button type="button" className="btn btn-sm" disabled={busy} onClick={() => change(c.hidden ? "show" : "hide", c.hidden ? "Back in your list" : "Hidden until there is a new message")}>
            {c.hidden ? "Show in my list" : "Hide"}
          </button>
          {c.isOwner ? (
            <button type="button" className="btn btn-sm" disabled={busy} onClick={() => change(c.archivedAt ? "unarchive" : "archive", c.archivedAt ? "Restored" : "Archived")}>
              {c.archivedAt ? "Restore from archive" : "Archive for everyone"}
            </button>
          ) : null}
          {direct ? null : confirmLeave ? (
            <span className="flex flex-wrap items-center gap-2 text-sm">
              Leave this conversation?
              <button type="button" className="btn btn-sm btn-primary" disabled={busy} onClick={() => change("leave", "You left", {}, onLeft)}>Leave</button>
              <button type="button" className="btn btn-sm" onClick={() => setConfirmLeave(false)}>Stay</button>
            </span>
          ) : (
            <button type="button" className="btn btn-sm" onClick={() => setConfirmLeave(true)}>Leave</button>
          )}
        </section>
      </div>
    </Drawer>
  );
}
