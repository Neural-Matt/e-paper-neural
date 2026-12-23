"use client";

import { FormEvent, ReactNode, useState } from "react";
import { Field, FormError, SubmitButton, useSubmit } from "@/components/account/AccountShell";
import { SelectField } from "@/components/admin/shared";
import { formatWhen, isLate, isOpen, isWorking, Issue, severities, severityChip, severityLabels, statusLabel, TextArea, useLoad } from "@/components/issues/shared";
import { Files } from "@/components/knowledge/Files";
import { Discussion } from "@/components/messages/Discussion";
import { Drawer } from "@/components/ui/Drawer";
import { useToast } from "@/components/ui/Toast";
import type { Severity } from "@/server/policy";
import { useDemoStore } from "@/state/demo-store";
import { api } from "@/state/shared-sync";

interface Event { id: string; kind: string; actor: string | null; detail: Record<string, unknown>; at: string }
type Step = "acknowledge" | "assign" | "severity" | "update" | "resolve" | "close" | "return" | "accept_risk" | "reopen";

const stepLabels: Record<Step, string> = {
  acknowledge: "Acknowledge", assign: "Assign", severity: "Change severity", update: "Update progress", resolve: "Mark resolved",
  close: "Close", return: "Send back", accept_risk: "Accept the risk", reopen: "Reopen",
};
const fieldWords: Record<string, string> = { corrective_action: "corrective action", root_cause: "root cause", target_date: "target date" };

/** Only the steps the server would allow, going by the `mine` flags and the status. */
function stepsFor(i: Issue): Step[] {
  const { owner, reporter, handler } = i.mine;
  const working = isWorking(i);
  const rules: Array<[Step, boolean]> = [
    ["acknowledge", i.status === "raised" && (owner || handler)],
    ["update", working && (owner || handler)],
    ["resolve", working && (owner || handler)],
    ["close", i.status === "resolved" && !owner && (handler || reporter)],
    ["return", i.status === "resolved" && !owner && (handler || reporter)],
    ["assign", working && (owner || handler)],
    ["severity", working && handler],
    ["accept_risk", (working || i.status === "resolved") && handler && !owner],
    ["reopen", !isOpen(i) && (handler || reporter)],
  ];
  return rules.filter(([, ok]) => ok).map(([step]) => step);
}

export function IssueDrawer({ issue, onClose, onChanged }: { issue: Issue; onClose: () => void; onChanged: () => Promise<void> }) {
  const { shared } = useDemoStore();
  const zone = shared?.tenant.timezone;
  const history = useLoad<{ events: Event[] }>(`/api/v1/issues/history?id=${encodeURIComponent(issue.id)}`);
  const [step, setStep] = useState<Step | null>(null);
  const { busy, error, setError, run } = useSubmit();
  const { pushToast } = useToast();
  const steps = stepsFor(issue);
  const nameOf = (id: unknown) => shared?.members.find((m) => m.id === id)?.name;

  const send = (action: Step, extra: object = {}) =>
    void run(async () => {
      try {
        await api("/api/v1/issues", "PATCH", { id: issue.id, action, ...extra });
      } catch (caught) {
        // A refusal often means someone else got there first, so show the current state.
        await Promise.all([onChanged(), history.reload()]);
        throw caught;
      }
      pushToast(`${issue.ref} updated`);
      setStep(null);
      await Promise.all([onChanged(), history.reload()]);
    });

  const details: Array<[string, ReactNode]> = [
    ["Status", statusLabel(issue.status)],
    ["Severity", <span key="s" className={severityChip(issue.severity)}>{severityLabels[issue.severity]} ({issue.severity})</span>],
    ["Category", issue.category],
    ["Confidential", issue.confidential ? "Yes" : "No"],
    ["Raised by", `${issue.reporter}, ${formatWhen(issue.created_at, zone)}`],
    ["Owner", issue.owner ?? "Unassigned"],
    ["Escalates to", issue.escalateTo ?? "Nobody"],
    ["Department", issue.department ?? "None"],
    ["Acknowledge by", `${formatWhen(issue.ack_due, zone)}${issue.ackBreached ? " (late)" : ""}`],
    ["Acknowledged", issue.acknowledged_at ? formatWhen(issue.acknowledged_at, zone) : "Not yet"],
    ["Resolve by", `${formatWhen(issue.resolve_due, zone)}${issue.resolveBreached ? " (late)" : ""}`],
    ["Target date", issue.target_date || "Not set"],
  ];
  if (issue.related_title) details.push(["About", issue.related_title]);
  if (issue.implicated?.length) details.push(["People named", issue.implicated.map((id) => nameOf(id) ?? "A member").join(", ")]);
  if (issue.resolved_at) details.push(["Resolved", formatWhen(issue.resolved_at, zone)]);
  if (issue.closed_at) details.push(["Closed", formatWhen(issue.closed_at, zone)]);
  const texts: Array<[string, string]> = [
    ["Description", issue.description], ["Impact", issue.impact], ["Evidence", issue.evidence],
    ["Corrective action", issue.corrective_action], ["Root cause", issue.root_cause], [issue.status === "accepted" ? "Why the risk was accepted" : "Resolution", issue.resolution],
  ];

  const sentence = (e: Event) => {
    const who = e.actor ?? "Titan";
    const d = e.detail ?? {};
    const because = d.reason ? ` Reason: ${d.reason}` : "";
    const note = d.note ? ` Note: ${d.note}` : "";
    const level = (s: unknown) => severityLabels[s as Severity] ?? String(s);
    switch (e.kind) {
      case "raised": return `${who} raised this as ${level(d.severity)}.`;
      case "acknowledged": return `${who} acknowledged it.`;
      case "assigned": return `${who} reassigned it.${because}`;
      case "severity": return `${who} changed the severity from ${level(d.from)} to ${level(d.to)}.${because}`;
      case "updated": {
        const fields = (Array.isArray(d.fields) ? d.fields : []).map((f) => fieldWords[String(f)] ?? String(f));
        return `${who} ${fields.length ? `updated the ${fields.join(", ")}` : "added a note"}.${note}`;
      }
      case "resolved": return `${who} marked it resolved.`;
      case "closed": return `${who} checked and closed it.${note}`;
      case "returned": return `${who} sent it back.${because}`;
      case "accepted": return `${who} accepted the risk.${because}`;
      case "reopened": return `${who} reopened it.${because}`;
      case "escalated": return `Titan escalated it to ${nameOf(d.to) ?? "a senior person"} because it was not ${d.stage === "ack" ? "acknowledged" : "resolved"} in time.`;
      default: return `${who}: ${e.kind}.`;
    }
  };

  return (
    <Drawer open onClose={onClose} title={issue.title} subtitle={`${issue.ref}${isLate(issue) ? " · Late" : ""}`}>
      <div className="space-y-5 [overflow-wrap:anywhere]">
        <section aria-label="Next steps" className="space-y-3">
          {steps.length ? (
            <div className="flex flex-wrap gap-2">
              {steps.map((s) => (
                <button
                  key={s}
                  type="button"
                  className={`btn btn-sm ${step === s ? "btn-primary" : ""}`}
                  disabled={busy}
                  aria-expanded={s === "acknowledge" ? undefined : step === s}
                  onClick={() => {
                    setError(null);
                    if (s === "acknowledge") send(s);
                    else setStep(step === s ? null : s);
                  }}
                >
                  {stepLabels[s]}
                </button>
              ))}
            </div>
          ) : (
            <p className="text-sm text-[var(--ink-3)]">There is nothing for you to do on this issue.</p>
          )}
          {issue.status === "resolved" && issue.mine.owner ? <p className="text-xs text-[var(--ink-3)]">Someone else must check and close it.</p> : null}
          {step ? <StepForm key={step} step={step} issue={issue} busy={busy} send={send} cancel={() => setStep(null)} /> : null}
          <FormError message={error} />
        </section>

        <dl className="grid grid-cols-[minmax(0,8rem)_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-sm">
          {details.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-[var(--ink-3)]">{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        {texts.filter(([, value]) => value).map(([label, value]) => (
          <section key={label}>
            <h3 className="text-xs font-semibold text-[var(--ink-2)]">{label}</h3>
            <p className="whitespace-pre-wrap text-sm">{value}</p>
          </section>
        ))}

        <section>
          <h3 className="mb-2 text-sm font-semibold">Files</h3>
          <Files key={issue.id} collection="flag" id={issue.id} canAdd />
        </section>

        <section>
          <h3 className="mb-2 text-sm font-semibold">Discussion</h3>
          <Discussion key={issue.id} collection="flag" id={issue.id} />
        </section>

        <section>
          <h3 className="mb-2 text-sm font-semibold">History</h3>
          {history.error ? (
            <div className="space-y-2">
              <FormError message={history.error} />
              <button type="button" className="btn btn-sm" onClick={() => void history.reload()}>Try again</button>
            </div>
          ) : !history.data ? (
            <p role="status" className="text-sm text-[var(--ink-3)]">Loading...</p>
          ) : !history.data.events.length ? (
            <p className="text-sm text-[var(--ink-3)]">No history yet.</p>
          ) : (
            <ol className="space-y-2">
              {history.data.events.map((e) => (
                <li key={e.id} className="border-l-2 border-[var(--line)] pl-3 text-sm">
                  <p>{sentence(e)}</p>
                  <p className="text-xs text-[var(--ink-3)]">{formatWhen(e.at, zone)}</p>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>
    </Drawer>
  );
}

function StepForm({ step, issue, busy, send, cancel }: { step: Step; issue: Issue; busy: boolean; send: (step: Step, extra: object) => void; cancel: () => void }) {
  const { shared } = useDemoStore();
  const [reason, setReason] = useState("");
  const [ownerId, setOwner] = useState("");
  const [severity, setSeverity] = useState<Severity>(issue.severity);
  const [corrective, setCorrective] = useState(issue.corrective_action);
  const [cause, setCause] = useState(issue.root_cause);
  const [target, setTarget] = useState(issue.target_date ?? "");
  const [resolution, setResolution] = useState("");
  const changed = {
    ...(corrective !== issue.corrective_action && { corrective_action: corrective }),
    ...(cause !== issue.root_cause && { root_cause: cause }),
    ...(target !== (issue.target_date ?? "") && { target_date: target }),
  };
  const needsReason = ["assign", "severity", "return", "accept_risk", "reopen"].includes(step);
  const unchanged = (step === "update" && !Object.keys(changed).length && !reason.trim()) || (step === "severity" && severity === issue.severity);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const extra =
      step === "assign" ? { ownerId, reason }
      : step === "severity" ? { severity, reason }
      : step === "update" ? { ...changed, note: reason }
      : step === "resolve" ? { resolution, ...(cause.trim() && { root_cause: cause }) }
      : step === "close" ? { note: reason }
      : { reason };
    send(step, extra);
  };

  return (
    <form onSubmit={submit} className="space-y-3 rounded-lg bg-[var(--surface-2)] p-3" aria-label={stepLabels[step]}>
      {step === "assign" ? (
        <SelectField label="New owner" autoFocus required value={ownerId} hint="The deadlines do not change." onChange={(e) => setOwner(e.target.value)}>
          <option value="" disabled>Choose a person</option>
          {(shared?.members ?? []).filter((m) => m.id !== issue.owner_id && !issue.implicated?.includes(m.id)).map((m) => (
            <option key={m.id} value={m.id}>{m.name}</option>
          ))}
        </SelectField>
      ) : null}
      {step === "severity" ? (
        <SelectField label="Severity" autoFocus value={severity} hint="Deadlines are worked out again from when the issue was raised." onChange={(e) => setSeverity(e.target.value as Severity)}>
          {severities.map((s) => (
            <option key={s} value={s}>{severityLabels[s]} ({s})</option>
          ))}
        </SelectField>
      ) : null}
      {step === "resolve" ? <TextArea label="How was it resolved?" autoFocus required minLength={3} maxLength={8000} value={resolution} onChange={(e) => setResolution(e.target.value)} /> : null}
      {step === "update" ? <TextArea label="Corrective action" autoFocus maxLength={8000} value={corrective} onChange={(e) => setCorrective(e.target.value)} /> : null}
      {step === "update" || step === "resolve" ? (
        <TextArea label="Root cause" rows={2} maxLength={2000} hint="Use the same words for the same cause, so repeats show in Trends." value={cause} onChange={(e) => setCause(e.target.value)} />
      ) : null}
      {step === "update" ? <Field label="Target date" type="date" value={target} onChange={(e) => setTarget(e.target.value)} /> : null}
      {needsReason ? (
        <TextArea label="Reason" rows={2} autoFocus={step === "return" || step === "accept_risk" || step === "reopen"} required minLength={3} maxLength={2000} value={reason} onChange={(e) => setReason(e.target.value)} />
      ) : step === "update" || step === "close" ? (
        <TextArea label="Note (optional)" rows={2} autoFocus={step === "close"} maxLength={2000} value={reason} onChange={(e) => setReason(e.target.value)} />
      ) : null}
      <div className="flex gap-2">
        {unchanged ? (
          <button type="button" className="btn btn-sm btn-primary" disabled>{stepLabels[step]}</button>
        ) : (
          <SubmitButton busy={busy} className="btn btn-sm btn-primary">{stepLabels[step]}</SubmitButton>
        )}
        <button type="button" className="btn btn-sm" onClick={cancel}>Cancel</button>
      </div>
    </form>
  );
}
