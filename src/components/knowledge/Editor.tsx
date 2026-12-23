"use client";

import { FormEvent, useState } from "react";
import { Field, FormError, SubmitButton, useSubmit } from "@/components/account/AccountShell";
import { SelectField } from "@/components/admin/shared";
import { CheckList } from "@/components/commitments/fields";
import { TextArea } from "@/components/issues/shared";
import { More } from "@/components/trackers/ui";
import { useToast } from "@/components/ui/Toast";
import { api, WorkspacePayload } from "@/state/shared-sync";
import { DocumentDetail, documentKinds, Related } from "./model";

export function Editor({ current, shared, onClose, onSaved }: { current: DocumentDetail | null; shared: WorkspacePayload; onClose: () => void; onSaved: (id: string) => Promise<void> }) {
  const d = current?.document;
  const submitted = current?.versions[0]?.status === "submitted";
  const [form, setForm] = useState(() => ({
    title: d?.title ?? "", kind: d?.kind ?? "Policy", approverId: d?.approver_id ?? "", body: current?.body ?? "", note: "",
    classification: d?.classification ?? "internal", audience: d?.audience ?? "everyone", unitId: d?.unit_id ?? "", people: d?.people ?? [],
    mustAcknowledge: d?.must_acknowledge ?? false, reviewOn: d?.review_on ?? "", expiresOn: d?.expires_on ?? "", retainUntil: d?.retain_until ?? "", related: (d?.related ?? []) as Related[],
  }));
  // Set once a new document exists, so a failed "send" does not create it twice.
  const [savedId, setSavedId] = useState(d?.id);
  const [bodySaved, setBodySaved] = useState<string | null>(current?.body ?? null);
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  const { busy, error, run } = useSubmit();
  const { pushToast } = useToast();
  const me = shared.member.id;
  const others = shared.members.filter((m) => m.id !== me);
  const draft = current?.versions[0]?.status === "draft" || current?.versions[0]?.status === "returned";

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const send = (event.nativeEvent as SubmitEvent).submitter?.getAttribute("value") === "send";
    void run(async () => {
      const { body, note, ...meta } = form;
      // Unchanged text is left alone, so changing settings does not start a new version.
      const changed = body !== bodySaved;
      const { id } = await api<{ id: string }>("/api/v1/documents", "POST", {
        document: { ...meta, id: savedId, unitId: meta.audience === "unit" ? meta.unitId || null : null, reviewOn: meta.reviewOn || null, expiresOn: meta.expiresOn || null, retainUntil: meta.retainUntil || null },
        ...(changed && !submitted && { body, note }),
      });
      setSavedId(id);
      setBodySaved(body);
      if (send) await api("/api/v1/documents", "PATCH", { action: "submit", id });
      pushToast(send ? "Sent for approval" : "Saved");
      await onSaved(id);
    });
  };
  const setRelated = (i: number, patch: Partial<Related>) => set({ related: form.related.map((r, at) => (at === i ? { ...r, ...patch } : r)) });
  const unsent = form.body !== bodySaved || draft || !current;

  return (
    <form onSubmit={submit} className="card card-pad space-y-3">
      <h3 className="text-lg font-semibold">{d ? "Edit document" : "New document"}</h3>
      {current?.document.live_version ? <p className="text-sm text-[var(--ink-3)]">Readers keep seeing version {current.document.live_version} until a new one is approved.</p> : null}
      <Field label="Title" required autoFocus maxLength={200} value={form.title} onChange={(e) => set({ title: e.target.value })} />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <SelectField label="Kind" value={form.kind} onChange={(e) => set({ kind: e.target.value })}>
          {documentKinds.map((k) => <option key={k}>{k}</option>)}
        </SelectField>
        <SelectField label="Who approves it" required value={form.approverId} onChange={(e) => set({ approverId: e.target.value })}>
          <option value="">Choose a person</option>
          {others.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </SelectField>
      </div>
      <TextArea label="Text" rows={16} maxLength={500000} readOnly={submitted} value={form.body} onChange={(e) => set({ body: e.target.value })}
        hint={submitted ? "This version is with the approver, so the text cannot change until they decide." : "Use # for headings, - for bullet points and **two stars** for bold."} />
      <More>
        <SelectField label="Who can read it" value={form.audience} onChange={(e) => set({ audience: e.target.value as typeof form.audience })}>
          <option value="everyone">All staff</option><option value="unit">One department</option><option value="people">Only the people I choose</option>
        </SelectField>
        {form.audience === "unit" ? (
          <SelectField label="Department" required value={form.unitId} onChange={(e) => set({ unitId: e.target.value })}>
            <option value="">Choose a department</option>
            {shared.units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </SelectField>
        ) : null}
        <CheckList legend={form.audience === "people" ? "Readers" : "Also let these people read it"} options={others.map((m) => ({ id: m.id, label: m.name }))} value={form.people} onChange={(people) => set({ people })} />
        <SelectField label="Classification" value={form.classification} onChange={(e) => set({ classification: e.target.value as typeof form.classification })} hint="A confidential document cannot be open to all staff.">
          <option value="internal">Internal</option><option value="restricted">Restricted</option><option value="confidential">Confidential</option>
        </SelectField>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.mustAcknowledge} onChange={(e) => set({ mustAcknowledge: e.target.checked })} />Readers must confirm they have read it</label>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Field label="Review by" type="date" value={form.reviewOn} onChange={(e) => set({ reviewOn: e.target.value })} />
          <Field label="Expires" type="date" value={form.expiresOn} onChange={(e) => set({ expiresOn: e.target.value })} />
          <Field label="Keep until" type="date" value={form.retainUntil} onChange={(e) => set({ retainUntil: e.target.value })} />
        </div>
        <fieldset className="min-w-0 space-y-2">
          <legend className="mb-1 text-xs font-medium text-[var(--ink-2)]">Related records</legend>
          {form.related.map((r, i) => (
            <div key={i} className="flex flex-wrap items-end gap-2 [&>div]:min-w-0 [&>div]:max-w-full">
              <Field label="Name" required maxLength={200} value={r.label} onChange={(e) => setRelated(i, { label: e.target.value })} />
              <Field label="Address in Titan" required maxLength={300} pattern="/($|[^\/\\].*)" title="Starts with a single /, such as /projects" value={r.link} onChange={(e) => setRelated(i, { link: e.target.value })} />
              <button type="button" className="btn btn-sm" aria-label={`Remove related record ${i + 1}`} onClick={() => set({ related: form.related.filter((_, at) => at !== i) })}>Remove</button>
            </div>
          ))}
          {form.related.length < 50 ? <button type="button" className="btn btn-sm" onClick={() => set({ related: [...form.related, { label: "", link: "/" }] })}>Add related record</button> : null}
        </fieldset>
        {!submitted ? <Field label="What changed in this version" maxLength={1000} value={form.note} onChange={(e) => set({ note: e.target.value })} /> : null}
      </More>
      <FormError message={error} />
      <div className="flex flex-wrap gap-2">
        <SubmitButton busy={busy} className="btn btn-primary">Save</SubmitButton>
        {!submitted && unsent ? <button type="submit" value="send" className="btn" disabled={busy || !form.body.trim()}>Save and send for approval</button> : null}
        <button type="button" className="btn" disabled={busy} onClick={() => { if (window.confirm("Close without saving?")) { if (savedId && !d) void onSaved(savedId); else onClose(); } }}>Cancel</button>
      </div>
    </form>
  );
}
