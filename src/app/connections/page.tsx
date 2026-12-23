"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { FormError } from "@/components/account/AccountShell";
import { LoadState } from "@/components/admin/shared";
import { BrowserOnly } from "@/components/commitments/BrowserOnly";
import { ConnectionCard } from "@/components/connections/ConnectionCard";
import { ConnectionForm } from "@/components/connections/ConnectionForm";
import { Connector } from "@/components/connections/shared";
import { TokenPanel } from "@/components/connections/TokenPanel";
import { useLoad } from "@/components/issues/shared";
import type { TrackerSummary } from "@/components/trackers/shared";
import { PageHeader } from "@/components/ui/PageHeader";
import type { WorkspacePayload } from "@/state/shared-sync";
import { useDemoStore } from "@/state/demo-store";

const notBuilt = ["Google Sheets", "Microsoft 365", "Outlook", "Google Calendar", "Teams", "Slack", "SharePoint", "Google Drive", "Sage", "QuickBooks", "Salesforce", "HubSpot", "Ameyo", "Dialshree", "KoboToolbox", "WhatsApp Business", "SFTP"];

function Connections() {
  const id = useSearchParams().get("id");
  const { data, error, reload } = useLoad<{ connectors: Connector[] }>("/api/v1/connectors");
  const trackers = useLoad<{ trackers: TrackerSummary[] }>("/api/v1/trackers");
  const [editing, setEditing] = useState<Connector | "new" | null>(null);
  const [issued, setIssued] = useState<{ id: string; token: string } | null>(null);
  if (!data) return <LoadState error={error} retry={() => void reload()} />;
  const reloadAll = async () => { await Promise.all([reload(), trackers.reload()]); };
  const shown = id ? data.connectors.filter((c) => c.id === id) : data.connectors;
  return (
    <div className="max-w-4xl space-y-5">
      <PageHeader title="Connections" description="Data that arrives in a tracker from another system." actions={<button type="button" className="btn btn-primary" onClick={() => setEditing("new")}>New connection</button>} />
      <FormError message={error ?? trackers.error} />
      {issued ? <TokenPanel id={issued.id} token={issued.token} onDone={() => setIssued(null)} /> : null}
      {id ? <Link href="/connections" className="btn btn-sm">All connections</Link> : null}
      {!shown.length ? <p className="card card-pad text-sm text-[var(--ink-3)]">{id ? "This connection is not available to you." : "No connections yet, or none that you can see."}</p> : null}
      {shown.map((c) => (
        <ConnectionCard key={c.id} connector={c} rows={trackers.data?.trackers.find((t) => t.id === c.trackerId)?.rows ?? null} reload={reloadAll} onEdit={() => setEditing(c)} onToken={(token) => setIssued({ id: c.id, token })} />
      ))}
      <section className="card card-pad space-y-2 text-sm">
        <h3 className="font-semibold">Not built yet</h3>
        <p>There is no ready-made connector for these:</p>
        <p className="text-[var(--ink-2)]">{notBuilt.join(", ")}.</p>
        <p>If a system offers a JSON or CSV address over https, you can use a general connection.</p>
      </section>
      {editing ? (
        <ConnectionForm
          connector={editing === "new" ? null : editing}
          trackers={trackers.data?.trackers ?? null}
          onClose={() => setEditing(null)}
          onSaved={async (saved, token) => { if (token) setIssued({ id: saved, token }); setEditing(null); await reloadAll(); }}
        />
      ) : null}
    </div>
  );
}

function Gate({ shared }: { shared: WorkspacePayload }) {
  if (!shared.member.permissions.capabilities.includes("data.import"))
    return (
      <div className="max-w-2xl space-y-5">
        <PageHeader title="Connections" />
        <p className="card card-pad text-sm text-[var(--ink-2)]">You need permission to import data to see or change connections.</p>
      </div>
    );
  return <Connections />;
}

export default function ConnectionsPage() {
  const { shared } = useDemoStore();
  if (!shared) return <BrowserOnly title="Connections">Connections are for shared workspaces, where the server fetches and receives data.</BrowserOnly>;
  return (
    <Suspense fallback={null}>
      <Gate shared={shared} />
    </Suspense>
  );
}
