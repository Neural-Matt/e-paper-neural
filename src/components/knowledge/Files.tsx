"use client";

import { FormEvent, useId, useRef, useState } from "react";
import { FormError, SubmitButton, useSubmit } from "@/components/account/AccountShell";
import { formatWhen, useLoad } from "@/components/issues/shared";
import { api, RequestError } from "@/state/shared-sync";

interface StoredFile { id: string; name: string; size: number; at: string; by: string; mine: boolean }
const sizeOf = (n: number) => (n >= 1_048_576 ? `${(n / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/** Files attached to one item. The server gives them the same access as the item itself. */
export function Files({ collection, id, canAdd }: { collection: string; id: string; canAdd: boolean }) {
  const { data, error, reload } = useLoad<{ files: StoredFile[] }>(`/api/v1/files?collection=${encodeURIComponent(collection)}&id=${encodeURIComponent(id)}`);
  const { busy, error: failed, run } = useSubmit();
  const [file, setFile] = useState<File | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const inputId = useId();

  const upload = (event: FormEvent) => {
    event.preventDefault();
    event.stopPropagation();
    if (!file || busy) return;
    void run(async () => {
      const form = new FormData();
      form.set("file", file);
      form.set("collection", collection);
      form.set("id", id);
      const response = await fetch("/api/v1/files", { method: "POST", body: form });
      const json = (await response.json().catch(() => ({}))) as { ok?: boolean; error?: string; code?: string };
      if (!response.ok || json.ok === false) throw new RequestError(json.error ?? "Titan could not reach the server.", response.status, json.code);
      setFile(null);
      if (input.current) input.current.value = "";
      await reload();
    });
  };
  const remove = (f: StoredFile) => {
    if (busy || !window.confirm(`Remove ${f.name}?`)) return;
    void run(async () => {
      await api("/api/v1/files", "DELETE", { id: f.id });
      await reload();
    });
  };

  return (
    <div className="space-y-2 text-sm">
      <FormError message={error} />
      {!data ? (
        error ? <button type="button" className="btn btn-sm" onClick={() => void reload()}>Try again</button> : <p role="status" className="text-[var(--ink-3)]">Loading files...</p>
      ) : data.files.length ? (
        <ul className="space-y-1">
          {data.files.map((f) => (
            <li key={f.id} className="flex flex-wrap items-center gap-x-2">
              <a href={`/api/v1/files?file=${encodeURIComponent(f.id)}`} download={f.name} className="min-w-0 break-all font-medium text-[var(--accent-ink)] underline">{f.name}</a>
              <span className="text-xs text-[var(--ink-3)]">{sizeOf(f.size)}, {f.by}, {formatWhen(f.at)}</span>
              {f.mine ? <button type="button" className="btn btn-ghost btn-sm no-print" disabled={busy} aria-label={`Remove ${f.name}`} onClick={() => remove(f)}>Remove</button> : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-[var(--ink-3)]">No files.</p>
      )}
      {canAdd ? (
        <form onSubmit={upload} className="no-print flex flex-wrap items-center gap-2">
          <label htmlFor={inputId} className="sr-only">Choose a file to add, up to 10 MB</label>
          <input ref={input} id={inputId} type="file" className="min-w-0 max-w-full text-xs" accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.csv,.txt,.md,.png,.jpg,.jpeg,.webp,.gif,.zip,.eml,.msg" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          {file ? <SubmitButton busy={busy} className="btn btn-sm">Add file</SubmitButton> : <span className="text-xs text-[var(--ink-3)]">Up to 10 MB.</span>}
        </form>
      ) : null}
      <FormError message={failed} />
    </div>
  );
}
