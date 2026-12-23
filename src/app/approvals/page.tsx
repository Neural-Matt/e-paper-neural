"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { BrowserOnly } from "@/components/commitments/BrowserOnly";
import { Delegations } from "@/components/flow/Delegations";
import { RequestList } from "@/components/flow/RequestList";
import { Workflows } from "@/components/flow/Workflows";
import { PageHeader } from "@/components/ui/PageHeader";
import { cn } from "@/lib/utils";
import { can } from "@/server/permissions";
import { useDemoStore } from "@/state/demo-store";
import type { WorkspacePayload } from "@/state/shared-sync";

function Approvals({ shared }: { shared: WorkspacePayload }) {
  const params = useSearchParams();
  const manage = can(shared.member.permissions, "workflows.manage");
  const tabs = [
    ["for-me", "For me"], ["mine", "My requests"], ...(manage || can(shared.member.permissions, "requests.view_all") ? [["all", can(shared.member.permissions, "requests.view_all") ? "All" : "My workflows"]] : []), ["delegation", "Delegation"], ...(manage ? [["workflows", "Workflows"]] : []),
  ];
  const tab = tabs.find(([id]) => id === params.get("tab"))?.[0] ?? "for-me";
  return (
    <div className="space-y-5">
      <PageHeader title="Requests and approvals" description="Ask for something, approve what is waiting for you, and follow it to the end." />
      <nav aria-label="Approval views" className="flex flex-wrap gap-1.5">
        {tabs.map(([id, label]) => (
          <Link key={id} href={`/approvals?tab=${id}`} aria-current={id === tab ? "page" : undefined} className={cn("btn btn-sm", id === tab && "btn-primary")}>{label}</Link>
        ))}
      </nav>
      {tab === "delegation" ? <Delegations shared={shared} /> : tab === "workflows" ? <Workflows shared={shared} /> : <RequestList key={tab} tab={tab as "for-me" | "mine" | "all"} openId={params.get("id")} shared={shared} />}
    </div>
  );
}

export default function ApprovalsPage() {
  const { shared } = useDemoStore();
  if (!shared) return <BrowserOnly title="Requests and approvals">Requests and approvals are for shared workspaces, where people sign in and approve each other&apos;s requests.</BrowserOnly>;
  return (
    <Suspense fallback={null}>
      <Approvals shared={shared} />
    </Suspense>
  );
}
