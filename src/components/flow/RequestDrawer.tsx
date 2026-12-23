"use client";

import { useState } from "react";
import { FormError, useSubmit } from "@/components/account/AccountShell";
import { LoadState } from "@/components/admin/shared";
import { formatWhen, TextArea, useLoad } from "@/components/issues/shared";
import { money } from "@/components/trackers/ui";
import { Drawer } from "@/components/ui/Drawer";
import { useToast } from "@/components/ui/Toast";
import { api, WorkspacePayload } from "@/state/shared-sync";
import { RequestItem, RunEvent, shown, statusChip, statusLabels } from "./model";
import { RequestForm } from "./RequestForm";

/** How far one step has got in the current round. */
function stepState(r: RequestItem, index: number, history: RunEvent[]) {
  const step = r.steps[index];
  const asks = r.approvals.filter((a) => a.step === index && a.round === r.round);
  const since = history.map((e) => e.kind).lastIndexOf("resubmitted");
  const events = history.slice(since + 1).filter((e) => e.detail?.step === step.name);
  if (events.some((e) => e.kind === "skipped")) return "Not needed";
  if (asks.some((a) => a.status === "rejected")) return "Not approved";
  if (asks.some((a) => a.status === "returned")) return "Sent back";
  if (asks.some((a) => a.status === "pending") && r.status === "open") return "Waiting";
  if (asks.some((a) => a.status === "approved")) return "Approved";
  if (events.some((e) => e.kind === "commitment")) return "Commitment created";
  if (events.some((e) => e.kind === "notified")) return "Sent";
  if (r.status === "needs_attention" && r.step === index) return "Stopped here";
  return ["open", "needs_attention"].includes(r.status) ? "Not started" : "Not reached";
}

/** The form's answers under their labels, then anything else an automatic workflow picked up. */
function valuesOf(r: RequestItem): Array<[string, string, string]> {
  const labelled = r.fields.map((f): [string, string, string] => [f.key, f.label, shown(f, r.data[f.key], r.currency)]);
  if (r.requester_id) return labelled;
  const words = (key: string) => key.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/_/g, " ").toLowerCase().replace(/^./, (c) => c.toUpperCase());
  const rest = Object.entries(r.data).filter(([key, value]) => key !== "id" && typeof value !== "object" && !r.fields.some((f) => f.key === key));
  return [...labelled, ...rest.map(([key, value]): [string, string, string] => [key, words(key), shown(undefined, value, r.currency)])];
}

export function RequestDrawer({ id, shared, onClose, onChanged }: { id: string; shared: WorkspacePayload; onClose: () => void; onChanged: () => Promise<void> }) {
  const { data, error, reload } = useLoad<{ requests: RequestItem[]; history: RunEvent[] }>(`/api/v1/requests?id=${encodeURIComponent(id)}`);
  const { busy, error: failed, run } = useSubmit();
  const { pushToast } = useToast();
  const [note, setNote] = useState("");
  const [changing, setChanging] = useState(false);
  const r = data?.requests[0];
  const history = data?.history ?? [];
  const name = (memberId: unknown) => shared.members.find((m) => m.id === memberId)?.name ?? "someone";

  const send = async (body: Record<string, unknown>, done: string) => {
    try {
      await api("/api/v1/requests", "POST", { id, ...body });
    } catch (caught) {
      // Someone else may have got there first, so show the latest alongside the reason.
      await Promise.all([reload(), onChanged()]);
      throw caught;
    }
    setNote("");
    setChanging(false);
    pushToast(done);
    await Promise.all([reload(), onChanged()]);
  };
  const act = (body: Record<string, unknown>, done: string) => {
    if (!busy) void run(() => send(body, done));
  };

  const sentence = (e: RunEvent) => {
    const who = e.actor ?? "Titan", d = e.detail ?? {};
    const behalf = d.for ? ` on behalf of ${name(d.for)}` : "";
    switch (e.kind) {
      case "started": return `${who} started this.`;
      case "asked": return `${String(d.step)}: asked ${Array.isArray(d.people) ? d.people.map(name).join(", ") : "the approvers"}.`;
      case "approved": return `${who} approved ${String(d.step)}${behalf}.`;
      case "rejected": return `${who} rejected it at ${String(d.step)}${behalf}.`;
      case "returned": return `${who} sent it back at ${String(d.step)}${behalf}.`;
      case "resubmitted": return `${who} changed it and sent it again.`;
      case "cancelled": return `${who} cancelled it.`;
      case "retried": return `${who} tried again.`;
      case "skipped": return `${String(d.step)} was not needed.`;
      case "notified": return `${String(d.step)}: told ${Array.isArray(d.people) ? d.people.map(name).join(", ") : "people"}.`;
      case "commitment": return `${String(d.step)}: created commitment ${String(d.ref)}.`;
      case "escalated": return `${String(d.step)} is late, so ${name(d.to)} was told.`;
      case "problem": return `Stopped: ${String(d.problem)}`;
      case "finished": return "Finished.";
      default: return `${who}: ${e.kind.replaceAll("_", " ")}.`;
    }
  };

  const own = r?.requester_id === shared.member.id;
  return (
    <Drawer open onClose={onClose} title={r?.name ?? "Request"} subtitle={r ? `${r.ref} · ${r.requester ?? "Started automatically"}` : undefined}>
      {!data ? (
        <LoadState error={error} retry={() => void reload()} />
      ) : !r ? (
        <p className="text-sm text-[var(--ink-2)]">This request is not available. You may no longer have access to it.</p>
      ) : changing ? (
        <RequestForm fields={r.fields} initial={r.data} currency={r.currency} shared={shared} submitLabel="Send again" onCancel={() => setChanging(false)} onSubmit={(values) => send({ action: "resubmit", data: values }, "Sent again")} />
      ) : (
        <div className="space-y-5 [overflow-wrap:anywhere]">
          <FormError message={error} />
          <div className="flex flex-wrap gap-1.5">
            <span className={statusChip(r.status)}>{statusLabels[r.status]}</span>
            {r.amount !== null ? <span className="chip">{money(r.amount, r.currency)}</span> : null}
          </div>
          {r.problem ? <p className="rounded-lg bg-[var(--critical-soft)] px-3 py-2 text-sm text-[var(--critical-ink)]">{r.problem}</p> : null}

          {r.myTurn && !own && r.status === "open" ? (
            <section aria-label="Your decision" className="space-y-2 rounded-xl bg-[var(--surface-2)] p-3">
              <p className="text-sm font-medium">{r.onBehalfOf ? `Waiting for you, on behalf of ${r.onBehalfOf}.` : "Waiting for your decision."}</p>
              <TextArea label="Note (needed to reject or send back)" rows={2} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} />
              <div className="flex flex-wrap gap-2">
                <button type="button" className="btn btn-primary" disabled={busy} onClick={() => act({ action: "approve", note }, "Approved")}>Approve</button>
                <button type="button" className="btn" disabled={busy || note.trim().length < 3} onClick={() => act({ action: "reject", note }, "Rejected")}>Reject</button>
                <button type="button" className="btn" disabled={busy || note.trim().length < 3} onClick={() => act({ action: "return", note }, "Sent back")}>Send back</button>
              </div>
            </section>
          ) : null}
          <div className="flex flex-wrap gap-2">
            {r.can.resubmit ? <button type="button" className="btn btn-primary" disabled={busy} onClick={() => setChanging(true)}>Change and send again</button> : null}
            {r.can.retry ? <button type="button" className="btn btn-primary" disabled={busy} onClick={() => act({ action: "retry" }, "Tried again")}>Try again</button> : null}
            {r.can.cancel ? <button type="button" className="btn" disabled={busy} onClick={() => { if (window.confirm("Cancel this request?")) act({ action: "cancel" }, "Cancelled"); }}>Cancel request</button> : null}
          </div>
          <FormError message={failed} />

          <dl className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-sm">
            {valuesOf(r).map(([key, label, value]) => (
              <div key={key} className="contents">
                <dt className="text-[var(--ink-3)]">{label}</dt>
                <dd className="whitespace-pre-wrap">{value}</dd>
              </div>
            ))}
          </dl>

          <section className="space-y-2">
            <h3 className="kicker">Steps</h3>
            <ol className="space-y-2">
              {r.steps.map((s, i) => (
                <li key={i} className="rounded-xl border border-[var(--line)] px-3 py-2 text-sm">
                  <p className="flex flex-wrap justify-between gap-2"><span className="font-medium">{i + 1}. {s.name}</span><span className="chip">{stepState(r, i, history)}</span></p>
                  {r.approvals.filter((a) => a.step === i && a.round === r.round && a.status !== "void").map((a) => (
                    <p key={a.id} className="mt-1 text-xs text-[var(--ink-2)]">
                      {a.status === "pending"
                        ? `Waiting for ${a.approver}${a.due_at ? `, due ${formatWhen(a.due_at, shared.tenant.timezone)}` : ""}${a.escalated_to ? `. ${name(a.escalated_to)} has been told it is late` : ""}`
                        : `${a.decidedBy ?? a.approver} ${a.status === "approved" ? "approved" : a.status === "rejected" ? "rejected" : "sent it back"}${a.delegation_id ? ` on behalf of ${a.approver}` : ""}${a.decided_at ? `, ${formatWhen(a.decided_at, shared.tenant.timezone)}` : ""}`}
                      {a.note ? `: "${a.note}"` : ""}
                    </p>
                  ))}
                </li>
              ))}
            </ol>
          </section>

          <section className="space-y-2">
            <h3 className="kicker">History</h3>
            <ol className="space-y-2">
              {history.map((e, i) => (
                <li key={i} className="border-l-2 border-[var(--line)] pl-3 text-sm">
                  <p>{sentence(e)}</p>
                  {e.detail?.note ? <p className="text-[var(--ink-2)]">&ldquo;{String(e.detail.note)}&rdquo;</p> : null}
                  <p className="text-xs text-[var(--ink-3)]">{formatWhen(e.at, shared.tenant.timezone)}</p>
                </li>
              ))}
            </ol>
          </section>
        </div>
      )}
    </Drawer>
  );
}
