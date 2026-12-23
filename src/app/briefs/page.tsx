"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { LoadState } from "@/components/admin/shared";
import { BriefView } from "@/components/briefs/BriefView";
import { Editions } from "@/components/briefs/Editions";
import { Schedules } from "@/components/briefs/Schedules";
import { BriefList } from "@/components/briefs/shared";
import { BrowserOnly } from "@/components/commitments/BrowserOnly";
import { FormError } from "@/components/account/AccountShell";
import { useLoad } from "@/components/issues/shared";
import { PageHeader } from "@/components/ui/PageHeader";
import { cn } from "@/lib/utils";
import type { WorkspacePayload } from "@/state/shared-sync";
import { useDemoStore } from "@/state/demo-store";

function Library({ shared }: { shared: WorkspacePayload }) {
  const schedules = useSearchParams().get("view") === "schedules";
  const { data, error, reload } = useLoad<BriefList>("/api/v1/briefs");
  if (!data) return <LoadState error={error} retry={() => void reload()} />;
  return (
    <div className="space-y-5">
      <PageHeader title="Briefs" description="Past editions of your briefs, and when new ones are made." />
      <FormError message={error} />
      <nav aria-label="Brief views" className="flex flex-wrap gap-1.5">
        <Link href="/briefs" aria-current={schedules ? undefined : "page"} className={cn("btn btn-sm", !schedules && "btn-primary")}>Editions</Link>
        <Link href="/briefs?view=schedules" aria-current={schedules ? "page" : undefined} className={cn("btn btn-sm", schedules && "btn-primary")}>Schedules</Link>
      </nav>
      {schedules ? <Schedules schedules={data.schedules} shared={shared} reload={reload} /> : <Editions editions={data.editions} />}
    </div>
  );
}

function Briefs({ shared }: { shared: WorkspacePayload }) {
  const id = useSearchParams().get("id");
  return id ? <BriefView key={id} id={id} shared={shared} /> : <Library shared={shared} />;
}

export default function BriefsPage() {
  const { shared } = useDemoStore();
  if (!shared) return <BrowserOnly title="Briefs">Saved briefs are for shared workspaces, where each person receives their own edition.</BrowserOnly>;
  return (
    <Suspense fallback={null}>
      <Briefs shared={shared} />
    </Suspense>
  );
}
