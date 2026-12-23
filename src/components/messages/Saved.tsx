"use client";

import Link from "next/link";
import { FormError, useSubmit } from "@/components/account/AccountShell";
import { LoadState } from "@/components/admin/shared";
import { formatWhen, useLoad } from "@/components/issues/shared";
import { api } from "@/state/shared-sync";
import { MessageText } from "./shared";

export interface Found { id: string; conversationId: string; kind: string; name: string; author: string; body: string; at: string }

export function Saved({ zone }: { zone: string }) {
  const { data, error, reload } = useLoad<{ results: Found[] }>("/api/v1/messages/search?saved=1");
  const action = useSubmit();
  if (!data) return <LoadState error={error} retry={() => void reload()} />;
  const unsave = (id: string) => {
    if (action.busy) return;
    void action.run(async () => {
      await api("/api/v1/messages", "PATCH", { id: Number(id), action: "unbookmark" });
      await reload();
    });
  };
  return (
    <div className="max-w-3xl space-y-3">
      <FormError message={action.error ?? error} />
      {data.results.length ? (
        <ul className="space-y-2">
          {data.results.map((r) => (
            <li key={r.id} className="card card-pad space-y-2">
              <p className="text-xs text-[var(--ink-3)]">
                <strong className="text-[var(--ink-1)]">{r.author}</strong>
                {r.name ? ` in ${r.name}` : ""} · {formatWhen(r.at, zone)}
              </p>
              <MessageText text={r.body} />
              <div className="flex gap-2">
                <Link href={`/messages?id=${encodeURIComponent(r.conversationId)}`} className="btn btn-sm">Open conversation</Link>
                <button type="button" className="btn btn-sm" disabled={action.busy} onClick={() => unsave(r.id)}>Unsave</button>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="card card-pad text-sm text-[var(--ink-3)]">You have no saved messages. Use “Save” on a message to keep it here.</p>
      )}
    </div>
  );
}
