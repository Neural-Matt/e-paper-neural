"use client";

import { ReactNode, SelectHTMLAttributes, useCallback, useEffect, useId, useState } from "react";
import { FormError } from "@/components/account/AccountShell";
import type { unitTypes } from "@/server/admin";
import type { Capability, PermissionSet, Resource } from "@/server/permissions";
import { api } from "@/state/shared-sync";

// Shapes returned by GET /api/v1/admin.
export type UnitType = (typeof unitTypes)[number] | "group";
export interface Member { id: string; name: string; email: string; jobTitle: string; role: string; orgUnitId: string | null; managerId: string | null; status: "active" | "suspended" }
export interface Unit { id: string; name: string; type: UnitType; parentId: string | null; headId: string | null; members: number }
export interface Role { key: string; name: string; permissions: PermissionSet; isSystem: boolean; inUse: boolean; members: number }
export interface Invitation { id: string; email: string; name: string; role: string; orgUnitId: string | null; expiresAt: string }
export interface Tenant { id: string; name: string; currency: string; timezone: string; requireMfa: boolean; emailDetails: boolean }
export interface AdminData { tenant: Tenant; members: Member[]; units: Unit[]; roles: Role[]; invitations: Invitation[] }
export interface TabProps { data: AdminData; reload: () => Promise<void> }

export const unitTypeLabels: Record<UnitType, string> = {
  group: "Organisation", subsidiary: "Subsidiary", country: "Country", region: "Region", branch: "Branch",
  business_unit: "Business unit", department: "Department", team: "Team", cost_centre: "Cost centre",
};

export const resourceLabels: Record<Resource, string> = {
  people: "People", work: "Tasks and actions", decisions: "Decisions", projects: "Projects",
  commercial: "Commercial", finance: "Finance", performance: "Performance", sources: "Data sources", issues: "Issues and flags",
};

export const capabilityLabels: Record<Capability, [string, string]> = {
  "members.manage": ["Manage members", "Invite, edit, suspend and remove people."],
  "roles.manage": ["Manage roles", "Create roles and choose what each one can see and change."],
  "tenant.manage": ["Manage the organisation", "Change organisation settings and departments."],
  "audit.read": ["Read the audit log", "See who changed what and when."],
  "decisions.decide": ["Make decisions", "Approve, defer or delegate decisions."],
  "data.export": ["Export data", "Download records out of Titan."],
  "data.import": ["Import data", "Bring records into Titan from files."],
  "issues.confidential": ["Handle confidential reports", "Read and manage confidential concerns, except any that name them."],
  "announcements.publish": ["Publish announcements", "Send announcements to the whole organisation or a department."],
  "updates.manage": ["Manage updates", "Decide which regular reports are due, and see who has submitted."],
  "workflows.manage": ["Manage workflows", "Build approval steps and automation, and see every request."],
  "ai.use": ["Use AI", "Ask Titan and get AI-written briefs."],
};

export const scopes = ["none", "own", "department", "all"] as const;
export const scopeLabels = { none: "None", own: "Their own", department: "Their department", all: "Everything" };

const rank = { none: 0, own: 1, department: 2, all: 3 };
export const scopeRank = (scope: keyof typeof rank) => rank[scope];

/** Mirrors the server rule that nobody may hand out more access than they hold. */
export function grantable(mine: PermissionSet, target: PermissionSet) {
  return (
    target.capabilities.every((c) => mine.capabilities.includes(c)) &&
    (Object.keys(target.resources) as Resource[]).every((r) => {
      const wanted = target.resources[r]!;
      return rank[wanted.read] <= rank[mine.resources[r]?.read ?? "none"] && rank[wanted.write] <= rank[mine.resources[r]?.write ?? "none"];
    })
  );
}

export const formatDate = (value: string) => new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

/** Units in tree order, each with its depth. */
export function unitTree(units: Unit[]) {
  const ids = new Set(units.map((u) => u.id));
  const out: Array<{ unit: Unit; depth: number }> = [];
  const walk = (unit: Unit, depth: number) => {
    out.push({ unit, depth });
    units.filter((u) => u.parentId === unit.id).forEach((u) => walk(u, depth + 1));
  };
  units.filter((u) => !u.parentId || !ids.has(u.parentId)).forEach((u) => walk(u, 0));
  return out;
}

export const indented = (name: string, depth: number) => `${"\u00a0\u00a0\u00a0".repeat(depth)}${name}`;

export function useAdminData() {
  const [data, setData] = useState<AdminData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(
    () =>
      api<AdminData>("/api/v1/admin").then(
        (next) => {
          setData(next);
          setError(null);
        },
        (caught: Error) => setError(caught.message),
      ),
    [],
  );
  useEffect(() => {
    void reload();
  }, [reload]);
  return { data, error, reload };
}

export function LoadState({ error, retry }: { error: string | null; retry: () => void }) {
  if (!error) return <p role="status" className="card card-pad text-sm text-[var(--ink-3)]">Loading...</p>;
  return (
    <div className="card card-pad space-y-3">
      <FormError message={error} />
      <button type="button" className="btn" onClick={retry}>Try again</button>
    </div>
  );
}

export function SelectField({ label, hint, children, ...select }: SelectHTMLAttributes<HTMLSelectElement> & { label: string; hint?: string; children: ReactNode }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-xs font-medium text-[var(--ink-2)]">{label}</label>
      <select {...select} id={id} aria-describedby={hint ? `${id}-hint` : undefined} className="input">
        {children}
      </select>
      {hint ? <p id={`${id}-hint`} className="mt-1 text-xs text-[var(--ink-3)]">{hint}</p> : null}
    </div>
  );
}

/** A card holding a table that scrolls sideways on small screens. */
export function TableCard({ title, description, action, head, children }: { title: string; description?: string; action?: ReactNode; head: string[]; children: ReactNode }) {
  return (
    <section className="card overflow-hidden">
      <div className="flex flex-wrap items-center gap-2 border-b border-[var(--line)] px-4 py-3">
        <div className="mr-auto">
          <h3 className="text-sm font-semibold">{title}</h3>
          {description ? <p className="text-xs text-[var(--ink-3)]">{description}</p> : null}
        </div>
        {action}
      </div>
      <div className="overflow-x-auto">
        <table className="min-w-full text-left text-sm">
          <thead className="bg-[var(--surface-2)] text-[11px] uppercase tracking-wide text-[var(--ink-3)]">
            <tr>
              {head.map((label) => (
                <th key={label} scope="col" className="px-4 py-2.5 font-semibold">{label}</th>
              ))}
            </tr>
          </thead>
          <tbody>{children}</tbody>
        </table>
      </div>
    </section>
  );
}

export function EmptyRow({ columns, children }: { columns: number; children: ReactNode }) {
  return (
    <tr>
      <td colSpan={columns} className="px-4 py-8 text-center text-sm text-[var(--ink-3)]">{children}</td>
    </tr>
  );
}
