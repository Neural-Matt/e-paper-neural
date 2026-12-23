"use client";

import Link from "next/link";
import { FormEvent, ReactNode, useEffect, useRef, useState } from "react";
import { Field, FormError, SubmitButton, useSubmit } from "@/components/account/AccountShell";
import { LoadState } from "@/components/admin/shared";
import { Files } from "@/components/knowledge/Files";
import { Discussion } from "@/components/messages/Discussion";
import { Drawer } from "@/components/ui/Drawer";
import { useToast } from "@/components/ui/Toast";
import { api, WorkspacePayload } from "@/state/shared-sync";
import { ActionForm, Step } from "./ActionForms";
import { describeEvent } from "./history";
import { Commitment, commitmentLink, formatDay, formatWhen, HistoryEvent, rightsFor, stateChip, stateLabels, useLoad } from "./shared";

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-[var(--ink-3)]">{label}</dt>
      <dd className="break-words text-sm">{children}</dd>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-1.5">
      <h3 className="kicker">{title}</h3>
      {children}
    </section>
  );
}

const prose = "whitespace-pre-wrap break-words text-sm text-[var(--ink-2)]";

export function CommitmentDrawer({ c, all, shared, reload, onClose }: { c: Commitment; all: Commitment[]; shared: WorkspacePayload; reload: () => Promise<void>; onClose: () => void }) {
  const { pushToast } = useToast();
  const { busy, error, setError, run } = useSubmit();
  const history = useLoad<{ events: HistoryEvent[] }>(`/api/v1/commitments/history?id=${encodeURIComponent(c.id)}`);
  const [step, setStep] = useState<Step | null>(null);
  const [linkLabel, setLinkLabel] = useState("");
  const [linkUrl, setLinkUrl] = useState("");
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => top.current?.focus(), []);

  const can = rightsFor(c, shared);
  const name = (id: string | null) => (id ? (shared.members.find((m) => m.id === id)?.name ?? "Someone not in your list") : "Nobody");
  const checklist = c.data.checklist ?? [];
  const evidence = c.data.evidence ?? [];

  const send = (action: string, extra: Record<string, unknown>, done: string, after?: () => void) => {
    if (busy) return;
    void run(async () => {
      try {
        await api("/api/v1/commitments", "PATCH", { id: c.id, action, ...extra });
      } catch (caught) {
        // Someone else may have moved it on, so show the latest alongside the reason.
        await reload();
        throw caught;
      }
      setStep(null);
      after?.();
      pushToast(done);
      await Promise.all([reload(), history.reload()]);
    });
  };
  const open = (next: Step) => {
    setError(null);
    setStep(next);
  };

  const addLink = (event: FormEvent) => {
    event.preventDefault();
    send("details", { details: { evidence: [...evidence, { label: linkLabel, url: linkUrl }] } }, "Evidence added", () => {
      setLinkLabel("");
      setLinkUrl("");
    });
  };

  const buttons: Array<[boolean, string, () => void, boolean?]> = [
    [can.accept, "Accept", () => send("accept", {}, "Accepted"), true],
    [can.verify, "Verify and close", () => send("verify", {}, "Verified and closed"), true],
    [can.sendBack, "Send back", () => open("return")],
    [can.decline, "Decline", () => open("decline")],
    [can.progress, "Update progress", () => open("progress")],
    [can.submit, "Hand in", () => open("submit")],
    [can.reopen, "Reopen", () => open("reopen")],
    [can.deadline, can.boss ? "Change deadline" : "Ask to move the deadline", () => open("deadline")],
    [can.defer, "Defer", () => open("defer")],
    [can.reassign, "Reassign", () => open("reassign")],
    [can.edit, "Edit details", () => open("details")],
    [can.cancel, "Cancel commitment", () => open("cancel")],
  ];

  return (
    <Drawer open onClose={onClose} title={c.data.title ?? c.ref} subtitle={`${c.ref} · ${c.data.owner || name(c.ownerId)}`}>
      <div ref={top} tabIndex={-1} className="space-y-5 outline-none">
        <div className="flex flex-wrap gap-1.5">
          <span className={stateChip(c.state)}>{stateLabels[c.state]}</span>
          {c.overdue ? <span className="chip chip-critical">Overdue</span> : null}
          <span className="chip">{c.data.priority ?? "Medium"} priority</span>
          {typeof c.data.progress === "number" ? <span className="chip">{c.data.progress}% done</span> : null}
        </div>

        <div className="flex flex-wrap gap-1.5">
          {buttons.filter(([show]) => show).map(([, label, act, primary]) => (
            <button key={label} type="button" className={primary ? "btn btn-sm btn-primary" : "btn btn-sm"} disabled={busy} onClick={act}>{label}</button>
          ))}
        </div>
        <FormError message={error} />
        {step ? <ActionForm key={step} step={step} c={c} boss={can.boss} all={all} shared={shared} busy={busy} send={send} onClose={() => setStep(null)} /> : null}

        <dl className="grid grid-cols-2 gap-3">
          <Fact label="Due">{formatDay(c.data.dueDate)}{c.data.dueTime ? `, ${c.data.dueTime}` : ""}</Fact>
          <Fact label="Original deadline">{formatDay(c.originalDue || c.data.dueDate)}</Fact>
          <Fact label="Deadline changes">{c.dueChanges}</Fact>
          <Fact label="Department">{c.department || "None"}</Fact>
          <Fact label="Assigned by">{name(c.assignedBy)}</Fact>
          <Fact label="Approver">{c.approverId ? name(c.approverId) : "None"}</Fact>
          <Fact label="Contributors">{c.contributors.length ? c.contributors.map(name).join(", ") : "None"}</Fact>
          <Fact label="Escalation contact">{c.escalateTo ? name(c.escalateTo) : "None"}</Fact>
          <Fact label="Estimate">{c.data.estimate != null ? `${c.data.estimate} hours` : "Not given"}</Fact>
          <Fact label="Actual effort">{c.data.actual != null ? `${c.data.actual} hours` : "Not given"}</Fact>
          {c.recurrence ? <Fact label="Repeats">{c.recurrence}</Fact> : null}
        </dl>

        {c.data.comment ? <Section title="Latest note"><p className={prose}>{c.data.comment}</p></Section> : null}
        <Section title="Description"><p className={prose}>{c.data.description || "None given."}</p></Section>
        <Section title="Expected outcome"><p className={prose}>{c.data.outcome || "None given."}</p></Section>
        <Section title="Acceptance criteria"><p className={prose}>{c.data.criteria || "None given."}</p></Section>

        {checklist.length ? (
          <Section title={`Checklist (${checklist.filter((i) => i.done).length} of ${checklist.length} done)`}>
            {checklist.map((item) => (
              <label key={item.id} className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={item.done}
                  disabled={busy || !can.edit}
                  onChange={(e) => send("details", { details: { checklist: checklist.map((i) => (i.id === item.id ? { ...i, done: e.target.checked } : i)) } }, "Checklist saved")}
                />
                <span className="min-w-0 break-words">{item.text}</span>
              </label>
            ))}
          </Section>
        ) : null}

        <Section title={c.evidenceRequired ? "Evidence (required)" : "Evidence"}>
          {evidence.length ? (
            <ul className="space-y-1 text-sm">
              {evidence.map((item, i) => (
                <li key={i} className="break-words">
                  {/^https?:\/\//i.test(item.url) ? (
                    <a href={item.url} target="_blank" rel="noopener noreferrer" className="text-[var(--accent-ink)] underline">{item.label}</a>
                  ) : (
                    item.label
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className={prose}>Nothing added yet.</p>
          )}
          {can.edit ? (
            <details>
              <summary className="cursor-pointer text-sm font-medium">Add evidence</summary>
              <form onSubmit={addLink} className="mt-2 space-y-2">
                <Field label="Name" required maxLength={200} value={linkLabel} onChange={(e) => setLinkLabel(e.target.value)} />
                <Field label="Link (optional)" type="url" pattern="[Hh][Tt][Tt][Pp][Ss]?://.+" title="A link starting with http:// or https://" maxLength={2000} value={linkUrl} onChange={(e) => setLinkUrl(e.target.value)} />
                <SubmitButton busy={busy} className="btn btn-sm">Add</SubmitButton>
              </form>
            </details>
          ) : null}
        </Section>

        {c.dependsOn.length ? (
          <Section title="Depends on">
            <ul className="space-y-1 text-sm">
              {c.dependsOn.map((id) => {
                const other = all.find((x) => x.id === id);
                return (
                  <li key={id} className="break-words">
                    {other ? (
                      <><Link href={commitmentLink(id)} scroll={false} className="text-[var(--accent-ink)] underline">{other.ref} {other.data.title}</Link> — {stateLabels[other.state]}</>
                    ) : (
                      "Work you cannot see"
                    )}
                  </li>
                );
              })}
            </ul>
          </Section>
        ) : null}

        <Section title="Files">
          <Files key={c.id} collection="actions" id={c.id} canAdd={can.progress || can.edit || can.verify || can.sendBack} />
        </Section>

        <Section title="Discussion">
          <Discussion key={c.id} collection="actions" id={c.id} />
        </Section>

        <Section title="History">
          {!history.data ? (
            <LoadState error={history.error} retry={() => void history.reload()} />
          ) : (
            <>
              <FormError message={history.error} />
              <ol className="space-y-2">
                {history.data.events.map((event) => {
                  const { text, note } = describeEvent(event, name);
                  return (
                    <li key={event.id} className="border-l-2 border-[var(--line)] pl-3 text-sm">
                      <p className="break-words">{text}</p>
                      {note ? <p className={prose}>&ldquo;{note}&rdquo;</p> : null}
                      <p className="text-xs text-[var(--ink-3)]">{formatWhen(event.at)}</p>
                    </li>
                  );
                })}
              </ol>
            </>
          )}
        </Section>
      </div>
    </Drawer>
  );
}
