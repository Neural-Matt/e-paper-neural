"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { FormError } from "@/components/account/AccountShell";
import { LoadState } from "@/components/admin/shared";
import { BrowserOnly } from "@/components/commitments/BrowserOnly";
import { useLoad } from "@/components/issues/shared";
import { KpiDetail } from "@/components/kpis/KpiDetail";
import { KpiForm } from "@/components/kpis/KpiForm";
import { KpiImport } from "@/components/kpis/KpiImport";
import { KpiLibrary } from "@/components/kpis/KpiLibrary";
import { Scorecards } from "@/components/kpis/Scorecards";
import { KpiItem, mayWriteKpis } from "@/components/kpis/shared";
import { PageHeader } from "@/components/ui/PageHeader";
import { cn } from "@/lib/utils";
import type { WorkspacePayload } from "@/state/shared-sync";
import { useDemoStore } from "@/state/demo-store";

function Kpis({ shared }: { shared: WorkspacePayload }) {
  const router = useRouter();
  const params = useSearchParams();
  const id = params.get("id");
  const cards = params.get("view") === "scorecards";
  const { data, error, reload } = useLoad<{ kpis: KpiItem[] }>("/api/v1/kpis");
  const [creating, setCreating] = useState(false);
  const [importing, setImporting] = useState(false);
  const opened = data?.kpis.find((k) => k.id === id);

  if (!data) return <LoadState error={error} retry={() => void reload()} />;
  if (id)
    return opened ? (
      <><FormError message={error} /><KpiDetail key={opened.id} kpi={opened} shared={shared} reload={reload} /></>
    ) : (
      <div className="card card-pad space-y-3 text-sm">
        <p>This KPI is not available. It may have been retired, or you no longer have access to it.</p>
        <Link href="/kpis" className="btn">All KPIs</Link>
      </div>
    );
  return (
    <div className="space-y-5">
      <PageHeader title="KPIs and scorecards" description="What is measured, the latest figures and how they add up." actions={!cards && mayWriteKpis(shared) ? <div className="flex flex-wrap gap-2">{shared.member.permissions.capabilities.includes("data.import") ? <button type="button" className="btn" onClick={() => setImporting(true)}>Import from Excel</button> : null}<button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>New KPI</button></div> : null} />
      <FormError message={error} />
      <nav aria-label="KPI views" className="flex flex-wrap gap-1.5">
        <Link href="/kpis" aria-current={cards ? undefined : "page"} className={cn("btn btn-sm", !cards && "btn-primary")}>KPI library</Link>
        <Link href="/kpis?view=scorecards" aria-current={cards ? "page" : undefined} className={cn("btn btn-sm", cards && "btn-primary")}>Scorecards</Link>
      </nav>
      {cards ? <Scorecards kpis={data.kpis} shared={shared} /> : <KpiLibrary kpis={data.kpis} />}
      {importing ? <KpiImport onClose={() => setImporting(false)} onSaved={reload} /> : null}
      {creating ? <KpiForm kpi={null} shared={shared} onClose={() => setCreating(false)} onSaved={async (made) => { await reload(); setCreating(false); router.push(`/kpis?id=${encodeURIComponent(made)}`); }} /> : null}
    </div>
  );
}

export default function KpisPage() {
  const { shared } = useDemoStore();
  if (!shared) return <BrowserOnly title="KPIs and scorecards">The KPI library and scorecards are for shared workspaces, where owners enter figures and others confirm them.</BrowserOnly>;
  return (
    <Suspense fallback={null}>
      <Kpis shared={shared} />
    </Suspense>
  );
}
