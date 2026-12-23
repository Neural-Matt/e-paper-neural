"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { BrowserOnly } from "@/components/commitments/BrowserOnly";
import { Scenarios } from "@/components/forecasts/Scenarios";
import { Trends } from "@/components/forecasts/Trends";
import { PageHeader } from "@/components/ui/PageHeader";
import { cn } from "@/lib/utils";
import type { WorkspacePayload } from "@/state/shared-sync";
import { useDemoStore } from "@/state/demo-store";

function Forecasts({ shared }: { shared: WorkspacePayload }) {
  const scenarios = useSearchParams().get("tab") === "scenarios";
  return (
    <div className="space-y-5">
      <PageHeader title="Forecasts" description="Where the figures are heading, and what might happen to cash." />
      <nav aria-label="Forecast views" className="no-print flex flex-wrap gap-1.5">
        <Link href="/forecasts" aria-current={scenarios ? undefined : "page"} className={cn("btn btn-sm", !scenarios && "btn-primary")}>Trends</Link>
        <Link href="/forecasts?tab=scenarios" aria-current={scenarios ? "page" : undefined} className={cn("btn btn-sm", scenarios && "btn-primary")}>Scenarios</Link>
      </nav>
      {scenarios ? <Scenarios shared={shared} /> : <Trends />}
    </div>
  );
}

export default function ForecastsPage() {
  const { shared } = useDemoStore();
  if (!shared) return <BrowserOnly title="Forecasts">Forecasts and scenarios are for shared workspaces, where figures are recorded over time.</BrowserOnly>;
  return (
    <Suspense fallback={null}>
      <Forecasts shared={shared} />
    </Suspense>
  );
}
