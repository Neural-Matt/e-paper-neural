"use client";

import Link from "next/link";
import { useState } from "react";
import { FormError, useSubmit } from "@/components/account/AccountShell";
import { LoadState, SelectField } from "@/components/admin/shared";
import { formatDay } from "@/components/commitments/shared";
import { formatWhen, TextArea, useLoad } from "@/components/issues/shared";
import { PageHeader } from "@/components/ui/PageHeader";
import { useToast } from "@/components/ui/Toast";
import { api, WorkspacePayload } from "@/state/shared-sync";
import { Editor } from "./Editor";
import { Files } from "./Files";
import { Markdown, parse } from "./Markdown";
import { DocumentDetail, versionLabels } from "./model";

export function DocumentView({ id, shared }: { id: string; shared: WorkspacePayload }) {
  const [version, setVersion] = useState<number | null>(null);
  const { data, error, reload } = useLoad<DocumentDetail>(`/api/v1/documents?id=${encodeURIComponent(id)}${version ? `&version=${version}` : ""}`);
  const [editing, setEditing] = useState<DocumentDetail | null>(null);
  const [note, setNote] = useState("");
  const { busy, error: failed, run } = useSubmit();
  const { pushToast } = useToast();
  const back = <Link href="/knowledge" className="btn btn-sm no-print">All documents</Link>;
  if (!data) return <div className="space-y-3">{back}<LoadState error={error} retry={() => void reload()} /></div>;
  if (editing)
    return <Editor current={editing} shared={shared} onClose={() => setEditing(null)} onSaved={async () => { await reload(); setEditing(null); }} />;

  const { document: d, can, versions, readers } = data;
  const me = shared.member.id;
  const owner = d.owner_id === me;
  const shown = versions.find((v) => v.version === data.version);
  const latest = versions[0];
  const blocks = parse(data.body);
  const headings = blocks.map((b, i) => ({ ...b, at: i })).filter((b) => b.type === "heading");
  const name = (memberId: string | null) => shared.members.find((m) => m.id === memberId)?.name ?? "Not in your list";

  const act = (body: Record<string, unknown>, done: string) => {
    if (busy) return;
    void run(async () => {
      try {
        await api("/api/v1/documents", "PATCH", { id, ...body });
      } catch (caught) {
        await reload();
        throw caught;
      }
      setNote("");
      pushToast(done);
      await reload();
    });
  };
  // Editing starts from the newest version, whichever one is on screen.
  const edit = () => {
    if (busy) return;
    void run(async () => setEditing(await api<DocumentDetail>(`/api/v1/documents?id=${encodeURIComponent(id)}`)));
  };

  return (
    <div className="space-y-4">
      {back}
      <PageHeader title={d.title} actions={<>
        {can.edit && !d.archived_at ? <button type="button" className="btn" disabled={busy} onClick={edit}>Edit</button> : null}
        {can.edit && !d.archived_at && latest && (latest.status === "draft" || latest.status === "returned") ? <button type="button" className="btn btn-primary" disabled={busy} onClick={() => act({ action: "submit" }, "Sent for approval")}>Send for approval</button> : null}
        {can.edit && !d.archived_at ? <button type="button" className="btn" disabled={busy} onClick={() => { if (window.confirm("Archive this document? Readers will no longer see it.")) act({ action: "archive" }, "Archived"); }}>Archive</button> : null}
      </>} />
      <div className="flex flex-wrap items-center gap-1.5 text-sm">
        <span className="chip">{d.kind}</span>
        <span className={d.classification === "internal" ? "chip" : "chip chip-warn"}>{d.classification}</span>
        {d.archived_at ? <span className="chip chip-critical">Archived</span> : null}
        {shown ? <span className={shown.status === "approved" ? "chip chip-good" : "chip chip-warn"}>Version {shown.version}: {versionLabels[shown.status]}</span> : null}
        <span className="text-[var(--ink-3)]">
          Owner {name(d.owner_id)}{d.review_on ? ` · review by ${formatDay(d.review_on)}` : ""}{d.expires_on ? ` · expires ${formatDay(d.expires_on)}` : ""}{d.retain_until ? ` · keep until ${formatDay(d.retain_until)}` : ""}
        </span>
      </div>
      {(owner || d.approver_id === me) && latest && latest.status !== "approved" ? (
        <p className="rounded-lg bg-[var(--warn-soft)] px-3 py-2 text-sm text-[var(--warn-ink)]">
          {d.live_version ? `Readers see version ${d.live_version} until version ${latest.version} is approved.` : "Readers cannot see this until a version is approved."}
          {latest.status === "returned" && latest.decisionNote ? ` Sent back: "${latest.decisionNote}"` : ""}
        </p>
      ) : null}
      <FormError message={error ?? failed} />

      {can.approve ? (
        <section className="card card-pad no-print space-y-2">
          <p className="text-sm font-medium">Version {latest.version} is waiting for your approval.{data.version !== latest.version ? " Choose it below to read it first." : ""}</p>
          <TextArea label="What needs changing (needed to return)" rows={2} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} />
          <div className="flex gap-2">
            <button type="button" className="btn btn-primary" disabled={busy || data.version !== latest.version} onClick={() => act({ action: "approve" }, "Approved")}>Approve</button>
            <button type="button" className="btn" disabled={busy || note.trim().length < 3} onClick={() => act({ action: "return", note }, "Returned")}>Return</button>
          </div>
        </section>
      ) : null}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,18rem)]">
        <article className="card card-pad min-w-0">
          {blocks.length ? <Markdown blocks={blocks} /> : <p className="text-sm text-[var(--ink-3)]">No text yet.</p>}
          {d.must_acknowledge && d.reads && d.live_version && !owner && !d.archived_at ? (
            <div className="no-print mt-4 border-t border-[var(--line)] pt-3 text-sm">
              {data.confirmed ? <p role="status">You confirmed version {d.live_version} on {formatWhen(data.confirmed, shared.tenant.timezone)}.</p> : data.version === d.live_version ? (
                <button type="button" className="btn btn-primary" disabled={busy} onClick={() => act({ action: "acknowledge" }, "Confirmed")}>I have read and understood this</button>
              ) : <p>Open version {d.live_version} to confirm you have read it.</p>}
            </div>
          ) : null}
        </article>
        <div className="min-w-0 space-y-4 text-sm [overflow-wrap:anywhere]">
          {headings.length ? (
            <nav aria-label="Contents" className="card card-pad no-print">
              <h3 className="mb-1 font-semibold">Contents</h3>
              <ul className="space-y-1">
                {headings.map((h) => <li key={h.at} style={{ paddingLeft: `${Math.max(0, h.level - 1) * 0.5}rem` }}><a href={`#h-${h.at}`} className="hover:underline">{h.lines[0].replaceAll("**", "")}</a></li>)}
              </ul>
            </nav>
          ) : null}
          {versions.length > 1 || (shown && shown.status !== "approved") ? (
            <section className="card card-pad no-print space-y-2">
              <SelectField label="Version shown" value={data.version ?? ""} onChange={(e) => setVersion(Number(e.target.value))}>
                {versions.map((v) => <option key={v.version} value={v.version}>{v.version}: {versionLabels[v.status]}{v.version === d.live_version ? " (current)" : ""}</option>)}
              </SelectField>
              {shown ? <p className="text-xs text-[var(--ink-3)]">Written by {shown.author}{shown.decidedBy && shown.decidedAt ? `. ${shown.status === "approved" ? "Approved" : "Returned"} by ${shown.decidedBy}, ${formatWhen(shown.decidedAt, shared.tenant.timezone)}` : ""}.{shown.note ? ` Changes: ${shown.note}` : ""}</p> : null}
            </section>
          ) : null}
          {d.related.length ? (
            <section className="card card-pad">
              <h3 className="mb-1 font-semibold">Related</h3>
              <ul className="space-y-1">{d.related.map((r, i) => <li key={i}><Link href={r.link} className="text-[var(--accent-ink)] underline">{r.label}</Link></li>)}</ul>
            </section>
          ) : null}
          <section className="card card-pad">
            <h3 className="mb-1 font-semibold">Files</h3>
            <Files collection="document" id={d.id} canAdd={can.edit} />
          </section>
          {readers ? (
            <section className="card card-pad">
              <h3 className="mb-1 font-semibold">Confirmed by {readers.filter((r) => r.confirmed).length} of {readers.length}</h3>
              <ul className="max-h-64 space-y-1 overflow-y-auto">
                {readers.map((r, i) => <li key={i} className="flex justify-between gap-2"><span>{r.name}</span><span className={r.confirmed ? "chip chip-good" : "chip"}>{r.confirmed ? "Confirmed" : "Not yet"}</span></li>)}
              </ul>
            </section>
          ) : null}
        </div>
      </div>
    </div>
  );
}
