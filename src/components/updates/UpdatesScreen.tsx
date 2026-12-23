"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { FormError } from "@/components/account/AccountShell";
import { LoadState } from "@/components/admin/shared";
import { useLoad } from "@/components/issues/shared";
import { PageHeader } from "@/components/ui/PageHeader";
import { cn } from "@/lib/utils";
import { can } from "@/server/permissions";
import type { WorkspacePayload } from "@/state/shared-sync";
import { Draft, MyUpdates } from "./MyUpdates";
import { CombinedReport, Reports } from "./Reports";
import { Setup } from "./Setup";
import type { Updates } from "./shared";

export function UpdatesScreen({ shared }: { shared: WorkspacePayload }) {
  const params = useSearchParams();
  const id = params.get("id");
  const template = params.get("template");
  const period = params.get("period");
  const manage = can(shared.member.permissions, "updates.manage");
  const asked = params.get("tab");
  const tab = asked === "reports" || (asked === "setup" && manage) ? asked : "mine";
  const { data, error, reload } = useLoad<Updates>("/api/v1/updates");
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  // A notification can point at an update newer than the list.
  useEffect(() => {
    if (id) void reload();
  }, [id, reload]);

  const tabs = [
    { id: "mine", label: "My updates", to: "/updates" },
    { id: "reports", label: "Reports", to: "/updates?tab=reports" },
    ...(manage ? [{ id: "setup", label: "Set up", to: "/updates?tab=setup" }] : []),
  ];

  return (
    <div className="min-w-0 space-y-4">
      <PageHeader title="Updates" description="Regular updates from people, and the reports made from them." />
      <nav aria-label="Updates sections" className="flex flex-wrap gap-1.5">
        {tabs.map((t) => (
          <Link key={t.id} href={t.to} scroll={false} aria-current={t.id === tab ? "page" : undefined} className={cn("btn btn-sm", t.id === tab && "btn-primary")}>{t.label}</Link>
        ))}
      </nav>
      {tab === "reports" && template && period ? (
        <CombinedReport key={`${template}-${period}`} template={template} period={period} shared={shared} />
      ) : !data ? (
        <LoadState error={error} retry={() => void reload()} />
      ) : (
        <>
          <FormError message={error} />
          {tab === "reports" ? (
            <Reports periods={data.periods} />
          ) : tab === "setup" ? (
            <Setup templates={data.templates} shared={shared} reload={reload} />
          ) : (
            <MyUpdates
              entries={data.mine}
              openId={id}
              zone={shared.tenant.timezone}
              drafts={drafts}
              setDraft={(entry, change, saved) => setDrafts((now) => ({ ...now, [entry]: change(now[entry] ?? saved) }))}
              reload={reload}
            />
          )}
        </>
      )}
    </div>
  );
}
