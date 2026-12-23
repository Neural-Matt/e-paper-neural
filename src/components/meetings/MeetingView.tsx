"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { Field, FormError, SubmitButton, useSubmit } from "@/components/account/AccountShell";
import { LoadState, SelectField } from "@/components/admin/shared";
import { formatDay, stateLabels } from "@/components/commitments/shared";
import { useExport } from "@/components/data/use-export";
import { TextArea, useLoad } from "@/components/issues/shared";
import { Files } from "@/components/knowledge/Files";
import { PageHeader } from "@/components/ui/PageHeader";
import { useToast } from "@/components/ui/Toast";
import type { State } from "@/server/commitments";
import { api, WorkspacePayload } from "@/state/shared-sync";
import { AgendaNotes } from "./AgendaNotes";
import { MeetingForm } from "./MeetingForm";
import { attendanceLabels, downloadIcs, MeetingDetail, minutesLabels, Outcome, whenIn } from "./model";

const stateWords = (s: string | null) => (s ? (stateLabels[s as State] ?? s) : "");

export function MeetingView({ id, shared }: { id: string; shared: WorkspacePayload }) {
  const { data, at, error, reload } = useLoad<MeetingDetail>(`/api/v1/meetings?id=${encodeURIComponent(id)}`);
  const { busy, error: failed, run } = useSubmit();
  const { pushToast } = useToast();
  const exporter = useExport();
  const [editing, setEditing] = useState(false);
  const [note, setNote] = useState("");
  const [approverId, setApproverId] = useState("");

  if (!data) return <div className="space-y-3"><Link href="/meetings" className="btn btn-sm">All meetings</Link><LoadState error={error} retry={() => void reload()} /></div>;
  const { meeting: m, people, outcomes, previous, can } = data;
  const zone = shared.tenant.timezone;
  const me = shared.member.id;
  const mine = people.find((p) => p.id === me);
  const organiser = shared.members.find((p) => p.id === m.organiser_id)?.name;
  const approver = m.approver_id ? (people.find((p) => p.id === m.approver_id)?.name ?? "Not in the list") : null;
  const started = new Date(m.starts_at).getTime() <= at;
  const live = m.status !== "cancelled" && m.minutes_status === "draft";

  const act = (body: Record<string, unknown>, done: string, after?: () => void) => {
    if (busy) return;
    void run(async () => {
      try {
        await api("/api/v1/meetings", "PATCH", { id: m.id, ...body });
      } catch (caught) {
        await reload();
        throw caught;
      }
      after?.();
      pushToast(done);
      await reload();
    });
  };

  return (
    <div className="space-y-4">
      <Link href="/meetings" className="btn btn-sm no-print">All meetings</Link>
      <PageHeader
        title={m.title}
        actions={<>
          {can.organise && m.status === "scheduled" ? <button type="button" className="btn" onClick={() => setEditing(true)}>Change</button> : null}
          <button type="button" className="btn" onClick={() => downloadIcs(m, zone)}>Add to calendar (.ics)</button>
          {exporter.allowed ? <button type="button" className="btn" onClick={() => void exporter.print(m.title)}>Print</button> : null}
          {can.organise && m.status === "scheduled" ? <button type="button" className="btn" disabled={busy} onClick={() => { if (window.confirm("Cancel this meeting? Everyone invited is told.")) act({ action: "cancel" }, "Meeting cancelled"); }}>Cancel meeting</button> : null}
        </>}
      />
      <FormError message={error} />

      <section className="card card-pad space-y-3 text-sm [overflow-wrap:anywhere]">
        <p>{m.ref} · {whenIn(m.starts_at, zone)} ({zone}) · {m.minutes} minutes{m.place ? ` · ${m.place}` : ""}</p>
        <p className="text-[var(--ink-2)]">Organised by {organiser ?? "someone no longer active"}. {approver ? `${approver} approves the minutes.` : "No minutes approver chosen."}{m.repeat ? ` Repeats ${m.repeat}.` : ""}</p>
        <div className="flex flex-wrap gap-1.5">
          <span className={m.status === "cancelled" ? "chip chip-critical" : "chip"}>{m.status === "scheduled" ? "Scheduled" : m.status === "held" ? "Held" : "Cancelled"}</span>
          {m.status !== "cancelled" ? <span className={m.minutes_status === "approved" ? "chip chip-good" : m.minutes_status === "submitted" ? "chip chip-warn" : "chip"}>{minutesLabels[m.minutes_status]}</span> : null}
        </div>
        {mine && m.status === "scheduled" && ["invited", "accepted", "declined"].includes(mine.attendance) ? (
          <div className="no-print flex flex-wrap items-center gap-2">
            <span>Can you come?</span>
            <button type="button" className={mine.attendance === "accepted" ? "btn btn-sm btn-primary" : "btn btn-sm"} aria-pressed={mine.attendance === "accepted"} disabled={busy} onClick={() => act({ action: "respond", attendance: "accepted" }, "Accepted")}>Accept</button>
            <button type="button" className={mine.attendance === "declined" ? "btn btn-sm btn-primary" : "btn btn-sm"} aria-pressed={mine.attendance === "declined"} disabled={busy} onClick={() => act({ action: "respond", attendance: "declined" }, "Declined")}>Decline</button>
          </div>
        ) : null}
        <FormError message={failed} />
      </section>

      {previous.length ? (
        <section className="card card-pad space-y-2 text-sm [overflow-wrap:anywhere]">
          <h3 className="font-semibold">Still open from earlier meetings</h3>
          <ul className="space-y-1">
            {previous.map((p) => (
              <li key={p.id}>
                {p.kind === "action" && p.recordId ? <Link href={`/commitments?id=${encodeURIComponent(p.recordId)}`} className="font-medium underline">{p.ref} {p.text}</Link> : <span className="font-medium">Decision: {p.text}</span>}
                <span className="text-[var(--ink-3)]"> · {p.owner ?? "No owner"}{p.due ? ` · due ${formatDay(p.due)}` : ""} · {p.kind === "action" ? stateWords(p.state) : p.status === "implemented" ? "Carried out, not yet checked" : "Agreed, not yet carried out"}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <AgendaNotes key={m.id} detail={data} started={started} shared={shared} reload={reload} />

      <section className="card card-pad space-y-3 text-sm [overflow-wrap:anywhere]">
        <h3 className="font-semibold">Actions and decisions</h3>
        <ul className="space-y-3">
          {outcomes.map((o) => <OutcomeRow key={o.id} o={o} me={me} organise={can.organise} approver={m.approver_id === me} busy={busy} act={act} />)}
        </ul>
        {!outcomes.length ? <p className="text-[var(--ink-3)]">None recorded.</p> : null}
        {can.organise && live ? <Capture shared={shared} busy={busy} act={act} /> : null}
      </section>

      <Attendance data={data} busy={busy} act={act} editable={can.organise && live && (started || m.status === "held")} />

      <section className="card card-pad space-y-2 text-sm no-print">
        <h3 className="font-semibold">Transcript consent</h3>
        <p className="text-[var(--ink-2)]">A transcript is a written record of what was said. Titan does not record the meeting. The organiser can paste one in only when everyone taking part agrees. If you withdraw your agreement, any transcript is removed.</p>
        <ul className="flex flex-wrap gap-1.5">
          {people.map((p) => <li key={p.id} className={p.transcriptConsent ? "chip chip-good" : "chip"}>{p.name}: {p.transcriptConsent ? "agrees" : "has not agreed"}</li>)}
        </ul>
        {mine && m.status !== "cancelled" ? (
          <button type="button" className="btn btn-sm" disabled={busy} onClick={() => {
            if (!mine.transcriptConsent) act({ action: "consent", consent: true }, "You agreed to a transcript");
            else if (!m.transcript || window.confirm("Withdraw? The saved transcript will be removed.")) act({ action: "consent", consent: false }, "Agreement withdrawn");
          }}>{mine.transcriptConsent ? "Withdraw my agreement" : "I agree to a transcript"}</button>
        ) : null}
      </section>

      {m.status !== "cancelled" ? (
        <section className="card card-pad space-y-2 text-sm">
          <h3 className="font-semibold">Minutes</h3>
          <p>{minutesLabels[m.minutes_status]}{approver ? ` (${approver})` : ""}.</p>
          {can.organise && m.minutes_status === "draft" ? (
            m.status !== "held" ? <p className="text-[var(--ink-3)]">Save notes first, then send the minutes for approval.</p>
            : <div className="no-print space-y-2">
              {!m.approver_id ? <SelectField label="Who approves the minutes" hint="They will be able to see this meeting." value={approverId} onChange={(e) => setApproverId(e.target.value)}><option value="">Choose</option>{shared.members.filter((p) => p.id !== m.organiser_id).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</SelectField> : null}
              <button type="button" className="btn btn-primary" disabled={busy || (!m.approver_id && !approverId)} onClick={() => { if (window.confirm("Send for approval? Save your notes first: they cannot be changed while being approved.")) act({ action: "submit", ...(m.approver_id ? {} : { approverId }) }, "Sent for approval"); }}>Send minutes for approval</button>
            </div>
          ) : null}
          {can.approve ? (
            <div className="no-print space-y-2">
              <TextArea label="What needs changing (needed to return)" rows={2} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} />
              <div className="flex gap-2">
                <button type="button" className="btn btn-primary" disabled={busy} onClick={() => act({ action: "approve" }, "Minutes approved")}>Approve minutes</button>
                <button type="button" className="btn" disabled={busy || note.trim().length < 3} onClick={() => act({ action: "return", note }, "Returned", () => setNote(""))}>Return</button>
              </div>
            </div>
          ) : null}
          <FormError message={failed} />
        </section>
      ) : null}

      <section className="card card-pad space-y-2">
        <h3 className="text-sm font-semibold">Files</h3>
        <Files collection="meeting" id={m.id} canAdd />
      </section>

      {editing ? <MeetingForm current={data} shared={shared} onClose={() => setEditing(false)} onSaved={async () => { await reload(); setEditing(false); }} /> : null}
    </div>
  );
}

type Act = (body: Record<string, unknown>, done: string, after?: () => void) => void;

function OutcomeRow({ o, me, organise, approver, busy, act }: { o: Outcome; me: string; organise: boolean; approver: boolean; busy: boolean; act: Act }) {
  const [step, setStep] = useState<"implemented" | "verified" | "dropped" | null>(null);
  const [note, setNote] = useState("");
  const decision = o.kind === "decision";
  const offers: Array<[boolean, "implemented" | "verified" | "dropped", string]> = [
    [o.status === "agreed" && (o.ownerId === me || organise), "implemented", "Mark carried out"],
    [o.status === "implemented" && o.ownerId !== me && (organise || approver), "verified", "Mark checked"],
    [(o.status === "agreed" || o.status === "implemented") && (organise || approver), "dropped", "Drop"],
  ];
  const words = { agreed: "Agreed", implemented: "Carried out, waiting to be checked", verified: "Carried out and checked", dropped: "Dropped" };
  return (
    <li className="space-y-1 border-l-2 border-[var(--line)] pl-3">
      <p>
        <span className="chip mr-1">{decision ? "Decision" : "Action"}</span>
        {!decision && o.recordId ? <Link href={`/commitments?id=${encodeURIComponent(o.recordId)}`} className="font-medium underline">{o.ref} {o.text}</Link> : <span className="font-medium">{o.text}</span>}
      </p>
      <p className="text-xs text-[var(--ink-3)]">
        {o.owner ?? "No owner"} · {decision ? words[o.status] : stateWords(o.state) || "Commitment"}
        {o.outcome ? ` · "${o.outcome}"` : ""}{o.verifiedBy ? ` · checked by ${o.verifiedBy}` : ""}
      </p>
      {decision ? (
        <div className="no-print flex flex-wrap gap-2">
          {offers.filter(([ok]) => ok).map(([, status, label]) => <button key={status} type="button" className="btn btn-sm" aria-expanded={step === status} onClick={() => setStep(step === status ? null : status)}>{label}</button>)}
        </div>
      ) : null}
      {step ? (
        <form className="no-print space-y-2" onSubmit={(e) => { e.preventDefault(); act({ action: "track", outcomeId: o.id, status: step, note }, "Decision updated", () => { setStep(null); setNote(""); }); }}>
          <Field label="What happened" autoFocus required minLength={3} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} />
          <SubmitButton busy={busy} className="btn btn-sm btn-primary">Save</SubmitButton>
        </form>
      ) : null}
    </li>
  );
}

function Capture({ shared, busy, act }: { shared: WorkspacePayload; busy: boolean; act: Act }) {
  const [kind, setKind] = useState<"assign" | "decide">("assign");
  const [text, setText] = useState("");
  const [ownerId, setOwner] = useState("");
  const [due, setDue] = useState("");
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const reset = () => { setText(""); setOwner(""); setDue(""); };
    if (kind === "assign") act({ action: "assign", text, ownerId, due }, "Action assigned. The owner is asked to accept it.", reset);
    else act({ action: "decide", text, ownerId: ownerId || null }, "Decision recorded", reset);
  };
  return (
    <form onSubmit={submit} className="no-print space-y-3 rounded-xl bg-[var(--surface-2)] p-3">
      <SelectField label="Add" value={kind} onChange={(e) => setKind(e.target.value as "assign" | "decide")}>
        <option value="assign">An action for someone</option><option value="decide">A decision</option>
      </SelectField>
      <Field label={kind === "assign" ? "What has to be done" : "What was decided"} required maxLength={kind === "assign" ? 300 : 1000} value={text} onChange={(e) => setText(e.target.value)} />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <SelectField label={kind === "assign" ? "Who does it" : "Who carries it out (optional)"} required={kind === "assign"} value={ownerId} onChange={(e) => setOwner(e.target.value)}>
          <option value="">{kind === "assign" ? "Choose a person" : "Nobody"}</option>
          {shared.members.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </SelectField>
        {kind === "assign" ? <Field label="Due date" type="date" required value={due} onChange={(e) => setDue(e.target.value)} /> : null}
      </div>
      <SubmitButton busy={busy} className="btn btn-sm btn-primary">{kind === "assign" ? "Assign action" : "Record decision"}</SubmitButton>
    </form>
  );
}

function Attendance({ data, busy, act, editable }: { data: MeetingDetail; busy: boolean; act: Act; editable: boolean }) {
  const [marks, setMarks] = useState<Record<string, string>>({});
  const changed = Object.entries(marks).map(([id, attendance]) => ({ id, attendance }));
  return (
    <section className="card card-pad space-y-2 text-sm">
      <h3 className="font-semibold">People ({data.people.length})</h3>
      <ul className="space-y-1">
        {data.people.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center justify-between gap-2">
            <span className="min-w-0 break-words">{p.name}</span>
            {editable ? (
              <>
                <select className="input no-print !w-auto" aria-label={`Attendance for ${p.name}`} value={marks[p.id] ?? (["present", "apologies", "absent"].includes(p.attendance) ? p.attendance : "")} onChange={(e) => setMarks((all) => ({ ...all, [p.id]: e.target.value }))}>
                  <option value="" disabled>{attendanceLabels[p.attendance] ?? p.attendance}</option>
                  <option value="present">Attended</option><option value="apologies">Sent apologies</option><option value="absent">Absent</option>
                </select>
                <span className="print-only">{attendanceLabels[marks[p.id] ?? p.attendance]}</span>
              </>
            ) : (
              <span className="chip">{attendanceLabels[p.attendance] ?? p.attendance}</span>
            )}
          </li>
        ))}
      </ul>
      {editable ? (
        <div className="no-print flex flex-wrap gap-2">
          <button type="button" className="btn btn-sm" onClick={() => setMarks(Object.fromEntries(data.people.map((p) => [p.id, p.attendance === "declined" ? "apologies" : "present"])))}>Mark everyone attended</button>
          {changed.length ? <button type="button" className="btn btn-sm btn-primary" disabled={busy} onClick={() => act({ action: "attendance", people: changed }, "Attendance saved", () => setMarks({}))}>Save attendance</button> : null}
        </div>
      ) : null}
    </section>
  );
}
