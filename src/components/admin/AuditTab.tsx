"use client";

import { useCallback, useEffect, useState } from "react";
import { FormError, useSubmit } from "@/components/account/AccountShell";
import { capabilityLabels, resourceLabels, scopeLabels, SelectField, UnitType, unitTypeLabels } from "@/components/admin/shared";
import { schemas } from "@/lib/schemas";
import { collections, PermissionSet, Resource, scopeFor } from "@/server/permissions";
import { useDemoStore } from "@/state/demo-store";
import { api } from "@/state/shared-sync";

interface Entry { id: string; at: string; action: string; entity: string; entityId: string; actor: string | null; label: string; changes: Array<{ field: string; from: unknown; to: unknown }> }
interface Page { entries: Entry[]; next: number | null }

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const words = (field: string) => capital(field.replace(/_/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase());

const adminEntities: Record<string, string> = { membership: "Member", invitation: "Invitation", org_unit: "Department", role: "Role", tenant: "Organisation", data_export: "Export", brief_schedule: "Automatic brief" };
const entityLabel = (entity: string) =>
  adminEntities[entity] ?? capital(schemas[entity.replace("record:", "") as keyof typeof schemas]?.singular ?? words(entity.replace("record:", "")));

const actions: Record<string, string> = { insert: "Added", update: "Changed", delete: "Deleted", restore: "Restored" };
const fieldLabels: Record<string, string> = {
  role_key: "Role", org_unit_id: "Department", parent_id: "Sits under", manager_id: "Manager", job_title: "Job title", display_name: "Name",
  user_id: "Sign-in account", two_step_verification: "Two-step verification", require_mfa: "Require two-step verification", settings: "Include details in emails", expires_at: "Expires",
  accepted_at: "Accepted", invited_by: "Invited by", deleted_at: "Deleted", is_system: "Built in", timezone: "Time zone",
};

/** The server has already replaced stored ids with names. */
function formatValue(field: string, value: unknown): string {
  if (value === null || value === undefined || value === "") return "empty";
  const text = String(value);
  if (field === "user_id") return "linked";
  if (field === "type" && text in unitTypeLabels) return unitTypeLabels[text as UnitType];
  if (field === "status") return capital(text);
  if (field === "settings") return (value as { emailDetails?: boolean }).emailDetails ? "Yes" : "No";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (/^\d{4}-\d{2}-\d{2}T/.test(text)) return new Date(text).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });
  const out = typeof value === "object" ? JSON.stringify(value) : text;
  return out.length > 160 ? `${out.slice(0, 160)}...` : out;
}

function permissionChanges(from: PermissionSet, to: PermissionSet) {
  const lines: string[] = [];
  for (const resource of Object.keys(resourceLabels) as Resource[]) {
    for (const mode of ["read", "write"] as const) {
      const a = from.resources?.[resource]?.[mode] ?? "none";
      const b = to.resources?.[resource]?.[mode] ?? "none";
      if (a !== b) lines.push(`${mode === "read" ? "View" : "Change"} ${resourceLabels[resource].toLowerCase()}: ${scopeLabels[a]} → ${scopeLabels[b]}`);
    }
  }
  const added = (to.capabilities ?? []).filter((c) => !from.capabilities?.includes(c));
  const removed = (from.capabilities ?? []).filter((c) => !to.capabilities?.includes(c));
  if (added.length) lines.push(`Now allowed: ${added.map((c) => capabilityLabels[c]?.[0] ?? c).join(", ")}`);
  if (removed.length) lines.push(`No longer allowed: ${removed.map((c) => capabilityLabels[c]?.[0] ?? c).join(", ")}`);
  return lines;
}

function Changes({ entry }: { entry: Entry }) {
  const lines = entry.changes.flatMap(({ field, from, to }) =>
    field === "permissions" && from && to
      ? permissionChanges(from as PermissionSet, to as PermissionSet)
      : [`${fieldLabels[field] ?? words(field)}: ${formatValue(field, from)} → ${formatValue(field, to)}`],
  );
  if (!lines.length) return null;
  return (
    <ul className="mt-1 space-y-0.5 text-xs text-[var(--ink-3)]">
      {lines.map((line) => (
        <li key={line} className="break-words">{line}</li>
      ))}
    </ul>
  );
}

export function AuditTab() {
  const { shared } = useDemoStore();
  const [kind, setKind] = useState("");
  if (!shared) return null;
  // The server only returns record types the reader can see in full.
  const kinds = [...Object.keys(adminEntities), ...collections.filter((c) => scopeFor(shared.member.permissions, c, "read") === "all").map((c) => `record:${c}`)];
  return (
    <div className="space-y-4">
      <div className="max-w-xs">
        <SelectField label="Kind" value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="">Everything</option>
          {kinds.map((k) => (
            <option key={k} value={k}>{entityLabel(k)}</option>
          ))}
        </SelectField>
      </div>
      {/* A new filter starts a new list. */}
      <AuditList key={kind} kind={kind} />
    </div>
  );
}

function AuditList({ kind }: { kind: string }) {
  const [page, setPage] = useState<Page | null>(null);
  const { busy, error, run } = useSubmit();

  const fetchPage = useCallback(
    (before?: number) => {
      const query = new URLSearchParams({ ...(kind && { kind }), ...(before && { before: String(before) }) });
      return api<Page>(`/api/v1/admin/audit?${query}`);
    },
    [kind],
  );
  const [firstError, setFirstError] = useState<string | null>(null);
  const loadFirst = useCallback(
    () =>
      fetchPage().then(
        (result) => {
          setPage(result);
          setFirstError(null);
        },
        (caught: Error) => setFirstError(caught.message),
      ),
    [fetchPage],
  );
  useEffect(() => {
    void loadFirst();
  }, [loadFirst]);

  if (!page) {
    return firstError ? (
      <div className="card card-pad space-y-3">
        <FormError message={firstError} />
        <button type="button" className="btn" onClick={() => { setFirstError(null); void loadFirst(); }}>Try again</button>
      </div>
    ) : (
      <p role="status" className="card card-pad text-sm text-[var(--ink-3)]">Loading...</p>
    );
  }

  const more = (before: number) =>
    run(async () => {
      const result = await fetchPage(before);
      setPage((prev) => ({ entries: [...(prev?.entries ?? []), ...result.entries], next: result.next }));
    });

  return (
    <section className="card overflow-hidden">
      {page.entries.length ? (
        <ol>
          {page.entries.map((entry) => (
            <li key={entry.id} className="border-b border-[var(--line)] px-4 py-3">
              <p className="text-sm">
                <span className="font-semibold">{entry.actor ?? "Titan"}</span> · {actions[entry.action] ?? words(entry.action)} {entityLabel(entry.entity).toLowerCase()}{" "}
                <span className="break-words font-medium">{entry.label === entry.entityId ? "" : entry.label}</span>
              </p>
              <time dateTime={entry.at} className="text-xs text-[var(--ink-3)]">{new Date(entry.at).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}</time>
              <Changes entry={entry} />
            </li>
          ))}
        </ol>
      ) : (
        <p className="px-4 py-8 text-center text-sm text-[var(--ink-3)]">Nothing has been recorded here yet.</p>
      )}
      {error || page.next ? (
        <div className="space-y-2 p-4">
          <FormError message={error} />
          {page.next ? (
            <button type="button" className="btn" disabled={busy} onClick={() => void more(page.next!)}>{busy ? "Loading..." : "Load more"}</button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
