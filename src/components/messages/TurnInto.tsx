"use client";

import { FormEvent, useState } from "react";
import { Field, FormError, SubmitButton, useSubmit } from "@/components/account/AccountShell";
import { SelectField } from "@/components/admin/shared";
import { NewCommitmentDrawer } from "@/components/commitments/NewCommitmentDrawer";
import type { Commitment } from "@/components/commitments/shared";
import { useLoad } from "@/components/issues/shared";
import { RaiseIssueDrawer } from "@/components/issues/RaiseIssue";
import { Drawer } from "@/components/ui/Drawer";
import { useToast } from "@/components/ui/Toast";
import { api, WorkspacePayload } from "@/state/shared-sync";
import type { TurnKind } from "./MessageItem";
import type { Message, MessageLink } from "./shared";

const titleFrom = (body: string) => body.trim().split("\n")[0].slice(0, 150);

/** Opens the matching form, filled in from the message. Nothing is created until the person confirms. */
export function TurnInto({ kind, message, shared, onClose, onLinked }: {
  kind: TurnKind; message: Message; shared: WorkspacePayload; onClose: () => void;
  /** Links the server has recorded against the message. */
  onLinked: (links: MessageLink[]) => void;
}) {
  const convert = async (body: object) => {
    const { created } = await api<{ created: MessageLink[] }>("/api/v1/messages/convert", "POST", { messageId: Number(message.id), ...body });
    return created;
  };

  if (kind === "commitment") return <FromCommitment message={message} shared={shared} convert={convert} onClose={onClose} onLinked={onLinked} />;
  if (kind === "issue") {
    return (
      <RaiseIssueDrawer
        open
        onClose={onClose}
        initial={{ title: titleFrom(message.body), description: message.body.slice(0, 8000) }}
        send={async (issue) => {
          const [made] = await convert({ to: "issue", issue });
          // The server never links a confidential report back to the conversation.
          if (!issue.confidential) onLinked([made]);
          return made;
        }}
      />
    );
  }
  return (
    <Drawer open onClose={onClose} title="Turn into a decision">
      <DecisionForm message={message} shared={shared} convert={convert} onClose={onClose} onLinked={onLinked} />
    </Drawer>
  );
}

interface FormProps { message: Message; shared: WorkspacePayload; convert: (body: object) => Promise<MessageLink[]>; onClose: () => void; onLinked: (links: MessageLink[]) => void }

function FromCommitment({ message, shared, convert, onClose, onLinked }: FormProps) {
  const { data } = useLoad<{ commitments: Commitment[] }>("/api/v1/commitments");
  return (
    <NewCommitmentDrawer
      shared={shared}
      all={data?.commitments ?? []}
      initial={{ title: titleFrom(message.body), description: message.body }}
      send={async (commitment) => {
        const created = await convert({ to: "commitment", commitment });
        onLinked(created);
        return { created };
      }}
      onClose={onClose}
      onCreated={async () => onClose()}
    />
  );
}

function DecisionForm({ message, shared, convert, onClose, onLinked }: FormProps) {
  const { pushToast } = useToast();
  const { busy, error, run } = useSubmit();
  const [title, setTitle] = useState(titleFrom(message.body));
  const [owner, setOwner] = useState("");
  const [deadline, setDeadline] = useState("");
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    void run(async () => {
      onLinked(await convert({ to: "decision", decision: { title, owner, deadline } }));
      pushToast("Decision requested");
      onClose();
    });
  };
  return (
    <form onSubmit={submit} className="space-y-4">
      <Field label="What needs deciding?" required autoFocus maxLength={300} value={title} onChange={(e) => setTitle(e.target.value)} />
      <SelectField label="Who decides" required value={owner} onChange={(e) => setOwner(e.target.value)}>
        <option value="">Choose a person</option>
        {shared.members.map((m) => <option key={m.id} value={m.id}>{m.id === shared.member.id ? `${m.name} (you)` : m.name}</option>)}
      </SelectField>
      <Field label="Needed by" type="date" required value={deadline} onChange={(e) => setDeadline(e.target.value)} />
      <FormError message={error} />
      <div className="flex gap-2">
        <SubmitButton busy={busy} className="btn btn-primary">Create decision</SubmitButton>
        <button type="button" className="btn" onClick={onClose}>Cancel</button>
      </div>
    </form>
  );
}
