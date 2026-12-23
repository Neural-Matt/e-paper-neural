"use client";

import { useState } from "react";
import { FormError, useSubmit } from "@/components/account/AccountShell";
import { useDemoStore } from "@/state/demo-store";
import { api } from "@/state/shared-sync";
import { Thread } from "./Thread";

/** The thread attached to a record. It is only started when someone opens it. */
export function Discussion({ collection, id }: { collection: string; id: string }) {
  const { shared } = useDemoStore();
  const { busy, error, run } = useSubmit();
  const [conversationId, setConversation] = useState<string | null>(null);
  if (!shared) return null;

  if (!conversationId) {
    return (
      <div className="space-y-2">
        <button
          type="button"
          className="btn btn-sm"
          disabled={busy}
          onClick={() => void run(async () => setConversation((await api<{ id: string }>("/api/v1/conversations", "POST", { kind: "record", collection, recordId: id })).id))}
        >
          {busy ? "Opening..." : "Open discussion"}
        </button>
        <FormError message={error} />
      </div>
    );
  }
  return <Thread key={conversationId} compact conversationId={conversationId} shared={shared} people={shared.members.filter((m) => m.id !== shared.member.id)} />;
}
