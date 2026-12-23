"use client";

import { FormEvent, ReactNode, useState } from "react";
import { Field, SubmitButton } from "@/components/account/AccountShell";
import { SelectField } from "@/components/admin/shared";
import type { WorkspacePayload } from "@/state/shared-sync";
import { changedDetails, DetailFields, detailsOf, TextArea } from "./fields";
import { Commitment, stateLabels } from "./shared";

export type Step = "decline" | "progress" | "submit" | "return" | "reopen" | "cancel" | "defer" | "deadline" | "reassign" | "details";
export type Send = (action: string, extra: Record<string, unknown>, done: string) => void;

const progressStates = ["not_started", "in_progress", "on_track", "at_risk", "blocked"] as const;
const reasonSteps = {
  decline: ["Why can you not take this on?", "Decline", "Declined"],
  return: ["What needs to change?", "Send back", "Sent back"],
  reopen: ["Why reopen it?", "Reopen", "Reopened"],
  cancel: ["Why cancel it?", "Cancel commitment", "Cancelled"],
} as const;

function Frame({ busy, label, onSubmit, onClose, children }: { busy: boolean; label: string; onSubmit: () => void; onClose: () => void; children: ReactNode }) {
  return (
    <form
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        onSubmit();
      }}
      className="space-y-3 rounded-xl border border-[var(--line-strong)] p-3"
    >
      {children}
      <div className="flex gap-2">
        <SubmitButton busy={busy} className="btn btn-primary">{label}</SubmitButton>
        <button type="button" className="btn" onClick={onClose}>Close</button>
      </div>
    </form>
  );
}

export function ActionForm({ step, c, boss, all, shared, busy, send, onClose }: {
  step: Step; c: Commitment; boss: boolean; all: Commitment[]; shared: WorkspacePayload; busy: boolean; send: Send; onClose: () => void;
}) {
  const [text, setText] = useState("");
  const [due, setDue] = useState("");
  const [person, setPerson] = useState("");
  const [state, setState] = useState<string>((progressStates as readonly string[]).includes(c.state) ? c.state : "in_progress");
  const [progress, setProgress] = useState(c.data.progress?.toString() ?? "");
  // What the form started from, so a reload behind it cannot make untouched fields look edited.
  const [before] = useState(() => ({ title: c.data.title ?? "", details: detailsOf(c) }));
  const [title, setTitle] = useState(before.title);
  const [details, setDetails] = useState(before.details);
  const reason = (label: string) => <TextArea label={label} required minLength={3} maxLength={2000} autoFocus value={text} onChange={(e) => setText(e.target.value)} />;
  const frame = { busy, onClose };

  if (step === "decline" || step === "return" || step === "reopen" || step === "cancel") {
    const [question, label, done] = reasonSteps[step];
    return <Frame {...frame} label={label} onSubmit={() => send(step, { reason: text }, done)}>{reason(question)}</Frame>;
  }
  if (step === "progress") {
    const stuck = state === "blocked" || state === "at_risk";
    return (
      <Frame {...frame} label="Save progress" onSubmit={() => send("progress", { state, note: text, ...(progress !== "" && { progress: Number(progress) }) }, "Progress saved")}>
        <SelectField label="How is it going?" autoFocus value={state} onChange={(e) => setState(e.target.value)}>
          {progressStates.map((s) => <option key={s} value={s}>{stateLabels[s]}</option>)}
        </SelectField>
        <Field label="Progress (%)" type="number" min={0} max={100} step={1} value={progress} onChange={(e) => setProgress(e.target.value)} />
        <TextArea label={stuck ? "What is in the way?" : "Note (optional)"} required={stuck} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} />
      </Frame>
    );
  }
  if (step === "submit") {
    return (
      <Frame {...frame} label="Hand in" onSubmit={() => send("submit", { note: text }, "Handed in")}>
        <TextArea label="Note (optional)" autoFocus maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} />
      </Frame>
    );
  }
  if (step === "defer" || step === "deadline") {
    const label = step === "defer" ? "Defer" : boss ? "Change deadline" : "Send request";
    return (
      <Frame {...frame} label={label} onSubmit={() => send(step, { reason: text, due }, step === "defer" ? "Deferred" : boss ? "Deadline changed" : "Request sent. The deadline has not moved yet.")}>
        {!boss ? <p className="text-xs text-[var(--ink-3)]">The person who assigned this decides. The deadline stays as it is until they change it.</p> : null}
        <Field label="New date" type="date" required autoFocus value={due} onChange={(e) => setDue(e.target.value)} />
        <TextArea label="Reason" required minLength={3} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} />
      </Frame>
    );
  }
  if (step === "reassign") {
    return (
      <Frame {...frame} label="Reassign" onSubmit={() => send("reassign", { owner: person, reason: text }, "Reassigned")}>
        <SelectField label="New owner" required autoFocus value={person} onChange={(e) => setPerson(e.target.value)}>
          <option value="">Choose a person</option>
          {shared.members.filter((m) => m.id !== c.ownerId).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </SelectField>
        <TextArea label="Reason" required minLength={3} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} />
      </Frame>
    );
  }
  const save = () => {
    const changes: Record<string, unknown> = changedDetails(details, before.details, c.data.checklist);
    if (boss && title.trim() !== before.title) changes.title = title;
    if (!Object.keys(changes).length) return onClose();
    send("details", { details: changes }, "Saved");
  };
  return (
    <Frame {...frame} label="Save" onSubmit={save}>
      {boss ? <Field label="Title" required maxLength={300} autoFocus value={title} onChange={(e) => setTitle(e.target.value)} /> : null}
      <DetailFields
        value={details}
        onChange={setDetails}
        agreed={boss}
        actualEffort
        people={shared.members.map((m) => ({ id: m.id, label: m.name }))}
        work={all.filter((x) => x.id !== c.id && (x.state !== "cancelled" || c.dependsOn.includes(x.id))).map((x) => ({ id: x.id, label: `${x.ref} ${x.data.title ?? ""}` }))}
        ownerIds={c.ownerId ? [c.ownerId] : []}
      />
    </Frame>
  );
}
