"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { FormError } from "@/components/account/AccountShell";
import { EmptyRow, LoadState, SelectField, TableCard } from "@/components/admin/shared";
import { formatDay } from "@/components/commitments/shared";
import { useLoad } from "@/components/issues/shared";
import { PageHeader } from "@/components/ui/PageHeader";
import { scopeFor } from "@/server/permissions";
import type { Hit } from "@/server/knowledge";
import { api, WorkspacePayload } from "@/state/shared-sync";
import { Editor } from "./Editor";
import { documentKinds, documentLink, DocumentSummary } from "./model";

const statusOf = (d: DocumentSummary) =>
  d.archivedAt ? "Archived" : d.draftStatus === "submitted" ? "Waiting for approval" : d.draftStatus === "returned" ? "Sent back" : d.draftStatus === "draft" || !d.liveVersion ? "Draft" : "Published";
const cell = "px-4 py-2.5 text-[var(--ink-2)]";

export function Library({ shared }: { shared: WorkspacePayload }) {
  const router = useRouter();
  const { data, error, reload } = useLoad<{ documents: DocumentSummary[] }>("/api/v1/documents");
  const [search, setSearch] = useState("");
  const [kind, setKind] = useState("");
  const [status, setStatus] = useState("");
  const [found, setFound] = useState<{ term: string; hits: Hit[]; error: string | null } | null>(null);
  const [writing, setWriting] = useState(false);
  const term = search.trim();

  useEffect(() => {
    if (term.length < 2) return;
    let stale = false;
    const timer = window.setTimeout(() => {
      api<{ results: Hit[] }>(`/api/v1/search?q=${encodeURIComponent(term)}`).then(
        ({ results }) => { if (!stale) setFound({ term, hits: results.filter((h) => h.link.startsWith("/knowledge?id=")), error: null }); },
        (caught: Error) => { if (!stale) setFound({ term, hits: [], error: caught.message }); },
      );
    }, 300);
    return () => {
      stale = true;
      window.clearTimeout(timer);
    };
  }, [term]);

  const mayWrite = scopeFor(shared.member.permissions, "users", "read") === "all";
  if (writing)
    return <Editor current={null} shared={shared} onClose={() => setWriting(false)} onSaved={async (id) => { await reload(); router.push(documentLink(id)); setWriting(false); }} />;

  const all = data?.documents ?? [];
  const current = term.length >= 2 && found?.term === term ? found : null;
  // Search covers the approved text; titles are matched here too, so drafts can still be found.
  const words = term.toLowerCase();
  const excerpt = new Map((current?.hits ?? []).map((h) => [h.link.slice("/knowledge?id=".length), h.detail]).reverse() as Array<[string, string]>);
  const rows = all.filter((d) => (!term || excerpt.has(d.id) || d.title.toLowerCase().includes(words)) && (!kind || d.kind === kind) && (status ? statusOf(d) === status : !d.archivedAt));
  const todo: Array<[string, DocumentSummary[]]> = [
    ["For you to confirm you have read", all.filter((d) => d.toConfirm)],
    ["For you to approve", all.filter((d) => d.toApprove && !d.archivedAt)],
  ];

  return (
    <div className="space-y-5">
      <PageHeader title="Knowledge" description="Policies, procedures and other documents. Readers see the last approved version until a new one is approved." actions={mayWrite ? <button type="button" className="btn btn-primary" onClick={() => setWriting(true)}>Write a document</button> : null} />
      {!data ? (
        <LoadState error={error} retry={() => void reload()} />
      ) : (
        <>
          <FormError message={error} />
          {todo.filter(([, list]) => list.length).map(([title, list]) => (
            <section key={title} className="card card-pad space-y-1 text-sm [overflow-wrap:anywhere]">
              <h3 className="font-semibold">{title}</h3>
              {list.map((d) => <p key={d.id}><Link href={documentLink(d.id)} className="font-medium underline">{d.title}</Link> <span className="text-[var(--ink-3)]">{d.kind}</span></p>)}
            </section>
          ))}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_12rem_12rem]">
            <div>
              <label htmlFor="document-search" className="mb-1 block text-xs font-medium text-[var(--ink-2)]">Search titles and approved text</label>
              <input id="document-search" type="search" className="input" maxLength={200} value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            <SelectField label="Kind" value={kind} onChange={(e) => setKind(e.target.value)}>
              <option value="">All kinds</option>
              {documentKinds.map((k) => <option key={k}>{k}</option>)}
            </SelectField>
            <SelectField label="Status" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">All but archived</option>
              {["Published", "Draft", "Waiting for approval", "Sent back", "Archived"].map((s) => <option key={s}>{s}</option>)}
            </SelectField>
          </div>
          {term.length >= 2 && !current ? <p role="status" className="text-sm text-[var(--ink-3)]">Searching...</p> : null}
          <FormError message={current?.error ?? null} />
          <TableCard title="Library" head={["Title", "Kind", "Owner", "Status", "Review by"]}>
            {rows.map((d) => (
              <tr key={d.id} className="border-t border-[var(--line)] row-hover">
                <th scope="row" className="min-w-60 px-4 py-2.5 font-medium">
                  <Link href={documentLink(d.id)} className="hover:underline">{d.title}</Link>
                  {excerpt.has(d.id) ? <span className="block max-w-md text-xs font-normal text-[var(--ink-3)]">{excerpt.get(d.id)}</span> : null}
                </th>
                <td className={cell}>{d.kind}</td>
                <td className={cell}>{d.owner}</td>
                <td className={cell}>{statusOf(d)}</td>
                <td className={`${cell} whitespace-nowrap`}>{d.reviewOn ? formatDay(d.reviewOn) : "—"}</td>
              </tr>
            ))}
            {!rows.length ? <EmptyRow columns={5}>{all.length ? "Nothing matches." : "No documents yet."}</EmptyRow> : null}
          </TableCard>
        </>
      )}
    </div>
  );
}
