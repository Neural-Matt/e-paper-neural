"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { LoadState } from "@/components/admin/shared";
import { BrowserOnly } from "@/components/commitments/BrowserOnly";
import { formatDay } from "@/components/commitments/shared";
import { PackReport } from "@/components/contracts/PackReport";
import type { PackContent } from "@/components/contracts/shared";
import { useExport } from "@/components/data/use-export";
import { useLoad } from "@/components/issues/shared";
import { PageHeader } from "@/components/ui/PageHeader";
import { useDemoStore } from "@/state/demo-store";

interface Shared { id: string; title: string; content: PackContent; publishedAt: string }

/** For outside clients: this page asks only for the packs shared with them. */
function Reports() {
  const exporter = useExport();
  const id = useSearchParams().get("id");
  const { data, error, reload } = useLoad<{ packs: Shared[] }>("/api/v1/contracts/packs");
  if (!data) return <LoadState error={error} retry={() => void reload()} />;
  const opened = data.packs.find((p) => p.id === id);
  if (opened)
    return (
      <div className="space-y-3">
        <div className="no-print flex flex-wrap gap-2">
          <Link href="/client-reports" className="btn btn-sm">All reports</Link>
          <button type="button" className="btn btn-sm" onClick={() => void exporter.print(opened.title, { clientReport: opened.id })}>Print or save as PDF</button>
        </div>
        <PackReport title={opened.title} content={opened.content} />
      </div>
    );
  return (
    <div className="space-y-5">
      <PageHeader title="Client reports" description="Reports that have been shared with you." />
      {id ? <p role="status" className="text-sm text-[var(--ink-2)]">That report is no longer available.</p> : null}
      <div className="space-y-2">
        {data.packs.map((p) => (
          <article key={p.id} className="card card-pad">
            <h3 className="font-semibold"><Link href={`/client-reports?id=${encodeURIComponent(p.id)}`} className="hover:underline">{p.title}</Link></h3>
            <p className="text-sm text-[var(--ink-3)]">{p.content.contract} · shared {formatDay(p.publishedAt)}</p>
          </article>
        ))}
        {!data.packs.length ? <p className="card card-pad text-sm text-[var(--ink-3)]">No reports have been shared with you yet.</p> : null}
      </div>
    </div>
  );
}

export default function ClientReportsPage() {
  const { shared } = useDemoStore();
  if (!shared) return <BrowserOnly title="Client reports">Client reports are for shared workspaces, where clients sign in to see what has been shared with them.</BrowserOnly>;
  return (
    <Suspense fallback={null}>
      <Reports />
    </Suspense>
  );
}
