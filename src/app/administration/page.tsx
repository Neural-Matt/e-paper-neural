"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { AuditTab } from "@/components/admin/AuditTab";
import { DepartmentsTab } from "@/components/admin/DepartmentsTab";
import { MembersTab } from "@/components/admin/MembersTab";
import { OrganisationTab } from "@/components/admin/OrganisationTab";
import { PolicyTab } from "@/components/admin/PolicyTab";
import { RolesTab } from "@/components/admin/RolesTab";
import { LoadState, TabProps, useAdminData } from "@/components/admin/shared";
import { FormError } from "@/components/account/AccountShell";
import { PageHeader } from "@/components/ui/PageHeader";
import { can, Capability } from "@/server/permissions";
import { cn } from "@/lib/utils";
import { useDemoStore } from "@/state/demo-store";

// A View is given the administration data. An Own tab loads its own.
const tabs: Array<{ id: string; label: string; capability: Capability; View?: (props: TabProps) => React.ReactNode; Own?: () => React.ReactNode }> = [
  { id: "members", label: "Members", capability: "members.manage", View: MembersTab },
  { id: "departments", label: "Departments", capability: "tenant.manage", View: DepartmentsTab },
  { id: "roles", label: "Roles", capability: "roles.manage", View: RolesTab },
  { id: "organisation", label: "Organisation", capability: "tenant.manage", View: OrganisationTab },
  { id: "reminders", label: "Reminders & escalation", capability: "tenant.manage", Own: PolicyTab },
  // Own data, because auditors may not call the administration endpoint.
  { id: "audit", label: "Audit log", capability: "audit.read", Own: AuditTab },
];

function AdminData({ View }: { View: (props: TabProps) => React.ReactNode }) {
  const { data, error, reload } = useAdminData();
  if (!data) return <LoadState error={error} retry={() => void reload()} />;
  return (
    <div className="space-y-4">
      <FormError message={error} />
      <View data={data} reload={reload} />
    </div>
  );
}

function AdministrationContent() {
  const { shared } = useDemoStore();
  const pathname = usePathname();
  const requested = useSearchParams().get("tab");
  const allowed = shared ? tabs.filter((t) => can(shared.member.permissions, t.capability)) : [];
  const tab = allowed.find((t) => t.id === requested) ?? allowed[0];

  if (!tab) {
    return (
      <div className="mx-auto max-w-2xl space-y-5">
        <PageHeader title="Administration" />
        <p className="card card-pad text-sm text-[var(--ink-2)]">
          {shared
            ? "Your role does not include administration. Ask an administrator if you need it."
            : "Administration is for shared workspaces, where people sign in to one organisation. This workspace is saved only in this browser."}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader title="Administration" description="People, structure, access and the record of changes." />
      <nav aria-label="Administration sections" className="flex gap-1 overflow-x-auto rounded-xl border border-[var(--line)] bg-white p-1">
        {allowed.map((t) => (
          <Link
            key={t.id}
            href={`${pathname}?tab=${t.id}`}
            scroll={false}
            aria-current={t.id === tab.id ? "page" : undefined}
            className={cn("whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-medium", t.id === tab.id ? "bg-[var(--ink-1)] text-white" : "text-[var(--ink-2)] hover:bg-[var(--surface-2)]")}
          >
            {t.label}
          </Link>
        ))}
      </nav>
      {tab.View ? <AdminData View={tab.View} /> : tab.Own ? <tab.Own key={tab.id} /> : null}
    </div>
  );
}

export default function AdministrationPage() {
  return (
    <Suspense fallback={null}>
      <AdministrationContent />
    </Suspense>
  );
}
