"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { Field, FormError, SubmitButton, useSubmit } from "@/components/account/AccountShell";
import { SelectField } from "@/components/admin/shared";
import { formatWhen, Issue, severities, severityLabels, TextArea } from "@/components/issues/shared";
import { Drawer } from "@/components/ui/Drawer";
import type { flagCategories } from "@/server/flags";
import type { Severity } from "@/server/policy";
import { useDemoStore } from "@/state/demo-store";
import { api } from "@/state/shared-sync";

type Category = (typeof flagCategories)[number];
type Related = { collection: string; id: string; title: string };

// The server's lists cannot be imported here, so the type keeps these in step with them.
const categoryMap: Record<Category, true> = {
  "For Attention": true, "For Action": true, "Decision Required": true, "Approval Required": true, "At Risk": true, Blocked: true, Urgent: true, Critical: true,
  "Financial Exposure": true, "Customer Escalation": true, "Operational Failure": true, "Compliance Concern": true, "Suspected Fraud or Misconduct": true,
  "Data Quality Concern": true, "Confidential Concern": true, "Improvement Opportunity": true,
};
const categories = Object.keys(categoryMap) as Category[];
const alwaysConfidential: Category[] = ["Suspected Fraud or Misconduct", "Confidential Concern"];

const responseTimes: Record<Severity, string> = {
  P1: "Acknowledge within 1 hour and resolve within 24 hours, including nights and weekends.",
  P2: "Acknowledge within 4 working hours and resolve within 3 working days.",
  P3: "Acknowledge within 1 working day and resolve within 10 working days.",
  P4: "Acknowledge within 2 working days and resolve within 20 working days.",
};

export function RaiseIssueDrawer({ open, onClose, related }: { open: boolean; onClose: () => void; related?: Related }) {
  if (!open) return null;
  return (
    <Drawer open onClose={onClose} title="Raise an issue" subtitle={related ? `About: ${related.title}` : undefined}>
      <RaiseForm onClose={onClose} related={related} />
    </Drawer>
  );
}

function RaiseForm({ onClose, related }: { onClose: () => void; related?: Related }) {
  const { shared } = useDemoStore();
  const { busy, error, setError, run } = useSubmit();
  const me = shared?.member.id;
  const people = shared?.members ?? [];
  const units = shared?.units ?? [];
  const ownDepartment = people.find((m) => m.id === me)?.department ?? "";
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<Category | "">("");
  const [severity, setSeverity] = useState<Severity | "">("");
  const [more, setMore] = useState(false);
  const [text, setText] = useState({ description: "", impact: "", evidence: "", targetDate: "" });
  const [department, setDepartment] = useState(units.some((u) => u.name === ownDepartment) ? ownDepartment : "");
  const [ownerId, setOwner] = useState("");
  const [wantsPrivate, setPrivate] = useState(false);
  const [implicated, setImplicated] = useState<string[]>([]);
  const [needsHandler, setNeedsHandler] = useState(false);
  const [done, setDone] = useState<{ id: string; ref: string; issue?: Issue } | null>(null);
  const forced = category !== "" && alwaysConfidential.includes(category);
  const confidential = forced || wantsPrivate;

  if (!shared) return <p className="text-sm text-[var(--ink-2)]">Issues need a shared workspace, where people sign in. This workspace is saved only in this browser.</p>;

  if (done) {
    return (
      <div className="space-y-3">
        <p role="status" className="text-sm">
          Issue raised. Its reference is <strong>{done.ref}</strong>.
        </p>
        {done.issue ? (
          <p className="text-sm text-[var(--ink-2)]">
            Acknowledge by {formatWhen(done.issue.ack_due, shared.tenant.timezone)}. Resolve by {formatWhen(done.issue.resolve_due, shared.tenant.timezone)}.
          </p>
        ) : null}
        <div className="flex gap-2">
          <Link href={`/issues?id=${encodeURIComponent(done.id)}`} className="btn btn-primary" onClick={onClose}>Open issue</Link>
          <button type="button" className="btn" onClick={onClose}>Done</button>
        </div>
      </div>
    );
  }

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      try {
        const raised = await api<{ id: string; ref: string }>("/api/v1/issues", "POST", {
          title, category, severity, ...text, department, confidential,
          implicated: confidential ? implicated : [],
          ownerId: ownerId || null,
          relatedCollection: related?.collection,
          relatedId: related?.id,
        });
        // The list gives the real deadlines. Failing to fetch them must not look like failing to raise.
        const list = await api<{ issues: Issue[] }>("/api/v1/issues").catch(() => null);
        setDone({ ...raised, issue: list?.issues.find((i) => i.id === raised.id) });
      } catch (caught) {
        // api() drops the error code. For a confidential report, 409 is the no_handler answer.
        if (confidential && (caught as { status?: number }).status === 409) {
          setMore(true);
          setNeedsHandler(true);
        }
        throw caught;
      }
    });
  };

  const toggleImplicated = (id: string, on: boolean) => {
    setImplicated((current) => (on ? [...current, id] : current.filter((v) => v !== id)));
    if (on && ownerId === id) setOwner("");
    setError(null);
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <Field label="What is the issue?" autoFocus autoComplete="off" required maxLength={300} value={title} onChange={(e) => setTitle(e.target.value)} />
      <SelectField label="Category" required value={category} onChange={(e) => setCategory(e.target.value as Category)}>
        <option value="" disabled>Choose a category</option>
        {categories.map((c) => (
          <option key={c} value={c}>{c}</option>
        ))}
      </SelectField>
      <SelectField
        label="Severity"
        required
        value={severity}
        hint={severity ? `Standard times: ${responseTimes[severity]} Your organisation may have set different times. You will see the exact deadlines after raising it.` : "Severity sets how quickly someone must respond."}
        onChange={(e) => setSeverity(e.target.value as Severity)}
      >
        <option value="" disabled>Choose a severity</option>
        {severities.map((s) => (
          <option key={s} value={s}>{severityLabels[s]} ({s})</option>
        ))}
      </SelectField>

      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1" checked={confidential} disabled={forced} onChange={(e) => setPrivate(e.target.checked)} />
        <span>
          Confidential report
          {forced ? <span className="block text-xs text-[var(--ink-3)]">This category is always confidential.</span> : null}
        </span>
      </label>
      {confidential ? (
        <div className="space-y-3 rounded-lg bg-[var(--surface-2)] p-3">
          <p className="text-xs text-[var(--ink-2)]">
            Only you, the person handling it, the person it is escalated to, and people whose role lets them handle confidential reports can see it. Anyone you name below will not be able to see it or handle it.
          </p>
          <fieldset>
            <legend className="mb-1 text-xs font-medium text-[var(--ink-2)]">People involved (optional)</legend>
            <div className="max-h-40 space-y-1 overflow-y-auto">
              {people.filter((m) => m.id !== me).map((m) => (
                <label key={m.id} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={implicated.includes(m.id)} onChange={(e) => toggleImplicated(m.id, e.target.checked)} />
                  {m.name}
                </label>
              ))}
              {people.every((m) => m.id === me) ? <p className="text-xs text-[var(--ink-3)]">Your role does not list other people. Name them in the description.</p> : null}
            </div>
          </fieldset>
        </div>
      ) : null}

      <button type="button" className="btn btn-ghost btn-sm" aria-expanded={more} onClick={() => setMore(!more)}>
        {more ? "Fewer options" : "More options"}
      </button>
      {more ? (
        <div className="space-y-4">
          <TextArea label="Description" maxLength={8000} value={text.description} onChange={(e) => setText({ ...text, description: e.target.value })} />
          <TextArea label="Impact" maxLength={8000} value={text.impact} onChange={(e) => setText({ ...text, impact: e.target.value })} />
          <TextArea label="Evidence" hint="Facts, links or references." maxLength={8000} value={text.evidence} onChange={(e) => setText({ ...text, evidence: e.target.value })} />
          {units.length ? (
            <SelectField label="Department" value={department} onChange={(e) => setDepartment(e.target.value)}>
              <option value="">No department</option>
              {units.map((u) => (
                <option key={u.id} value={u.name}>{u.name}</option>
              ))}
            </SelectField>
          ) : null}
          <SelectField
            label="Who should handle it"
            required={needsHandler}
            value={ownerId}
            hint={needsHandler ? "Choose someone who is not involved." : "Leave empty and Titan chooses."}
            onChange={(e) => setOwner(e.target.value)}
          >
            <option value="">Choose automatically</option>
            {people.filter((m) => !(confidential && implicated.includes(m.id))).map((m) => (
              <option key={m.id} value={m.id}>{m.name}</option>
            ))}
          </SelectField>
          <Field label="Target date" type="date" value={text.targetDate} onChange={(e) => setText({ ...text, targetDate: e.target.value })} />
        </div>
      ) : null}
      <FormError message={error} />
      <div className="flex gap-2">
        <SubmitButton busy={busy} className="btn btn-primary">Raise issue</SubmitButton>
        <button type="button" className="btn" onClick={onClose}>Cancel</button>
      </div>
    </form>
  );
}
