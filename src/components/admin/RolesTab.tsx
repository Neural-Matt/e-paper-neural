"use client";

import { FormEvent, useState } from "react";
import { Plus } from "lucide-react";
import { Field, FormError, SubmitButton, useSubmit } from "@/components/account/AccountShell";
import { capabilityLabels, resourceLabels, Role, scopeLabels, scopeRank, scopes, SelectField, TableCard, TabProps } from "@/components/admin/shared";
import { Drawer } from "@/components/ui/Drawer";
import { useToast } from "@/components/ui/Toast";
import type { Capability, PermissionSet, Resource, Scope } from "@/server/permissions";
import { useDemoStore } from "@/state/demo-store";
import { covers } from "@/server/permissions";
import { api } from "@/state/shared-sync";

const cell = "px-4 py-2.5 text-[var(--ink-2)]";
const resources = Object.keys(resourceLabels) as Resource[];

/** A complete permission set, limited to what the person editing holds when `limit` is given. */
function complete(set: PermissionSet | null, limit?: PermissionSet): PermissionSet {
  const cap = (scope: Scope, max: Scope) => (scopeRank(scope) > scopeRank(max) ? max : scope);
  return {
    resources: Object.fromEntries(
      resources.map((r) => {
        const access = set?.resources[r] ?? { read: "none", write: "none" };
        if (!limit) return [r, access];
        const read = cap(access.read, limit.resources[r]?.read ?? "none");
        return [r, { read, write: cap(cap(access.write, limit.resources[r]?.write ?? "none"), read) }];
      }),
    ),
    capabilities: (set?.capabilities ?? []).filter((c) => !limit || limit.capabilities.includes(c)),
  };
}

type Editing = { role: Role | null; copyFrom: string };

export function RolesTab({ data, reload }: TabProps) {
  const { shared } = useDemoStore();
  const { pushToast } = useToast();
  const { busy, error, run } = useSubmit();
  const [editing, setEditing] = useState<Editing | null>(null);
  if (!shared) return null;

  const lockedWhy = (role: Role) =>
    role.key === "super_admin" ? "The Super Administrator role cannot be changed."
    : role.key === shared.member.role ? "This is your own role. Ask another administrator to change it."
    : !covers(shared.member.permissions, role.permissions) ? "This role has more access than yours."
    : null;

  const remove = (role: Role) => {
    if (!window.confirm(`Delete the role ${role.name}? This cannot be undone.`)) return;
    void run(async () => {
      await api("/api/v1/admin/roles", "DELETE", { key: role.key });
      pushToast("Role deleted");
      await reload();
    });
  };

  return (
    <div className="space-y-5">
      <FormError message={error} />
      <TableCard
        title="Roles"
        description="A role decides what people can see, change and do."
        head={["Role", "Kind", "People", "Actions"]}
        action={
          <button type="button" className="btn btn-sm btn-primary" onClick={() => setEditing({ role: null, copyFrom: "" })}>
            <Plus className="h-3.5 w-3.5" aria-hidden /> New role
          </button>
        }
      >
        {data.roles.map((role) => (
          <tr key={role.key} className="border-t border-[var(--line)] row-hover">
            <th scope="row" className="px-4 py-2.5 font-medium">
              {role.name} {role.key === shared.member.role ? <span className="chip">Yours</span> : null}
            </th>
            <td className={cell}>{role.isSystem ? "Built in" : "Custom"}</td>
            <td className={`${cell} tabular-nums`}>{role.members}</td>
            <td className={cell}>
              <div className="flex gap-1.5">
                <button type="button" className="btn btn-sm" aria-label={`${lockedWhy(role) ? "View" : "Edit"} ${role.name}`} onClick={() => setEditing({ role, copyFrom: "" })}>
                  {lockedWhy(role) ? "View" : "Edit"}
                </button>
                <button type="button" className="btn btn-sm" aria-label={`Copy ${role.name}`} onClick={() => setEditing({ role: null, copyFrom: role.key })}>Copy</button>
                {!role.isSystem && !role.inUse && !lockedWhy(role) ? (
                  <button type="button" className="btn btn-sm text-[var(--critical-ink)]" aria-label={`Delete ${role.name}`} disabled={busy} onClick={() => remove(role)}>Delete</button>
                ) : null}
              </div>
            </td>
          </tr>
        ))}
      </TableCard>
      {editing ? (
        <RoleDrawer editing={editing} locked={editing.role ? lockedWhy(editing.role) : null} mine={shared.member.permissions} data={data} reload={reload} onClose={() => setEditing(null)} />
      ) : null}
    </div>
  );
}

function RoleDrawer({ editing: { role, copyFrom }, locked, mine, data, reload, onClose }: TabProps & { editing: Editing; locked: string | null; mine: PermissionSet; onClose: () => void }) {
  const { pushToast } = useToast();
  const { busy, error, run } = useSubmit();
  const source = (key: string) => data.roles.find((r) => r.key === key)?.permissions ?? null;
  const [name, setName] = useState(role?.name ?? "");
  const [from, setFrom] = useState(copyFrom);
  const [set, setSet] = useState(() => (role ? complete(role.permissions) : complete(source(copyFrom), mine)));
  const reduced = !role && from && !covers(mine, source(from) ?? { resources: {}, capabilities: [] });

  const change = (resource: Resource, mode: "read" | "write", scope: Scope) => {
    const access = { ...set.resources[resource]!, [mode]: scope };
    // Change can never be wider than View.
    if (scopeRank(access.write) > scopeRank(access.read)) access.write = access.read;
    setSet({ ...set, resources: { ...set.resources, [resource]: access } });
  };

  const save = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      await api("/api/v1/admin/roles", "PUT", { key: role?.key, name, permissions: set });
      pushToast(role ? "Role saved" : "Role created");
      await reload();
      onClose();
    });
  };

  return (
    <Drawer open onClose={onClose} title={role ? role.name : "New role"}>
      <form onSubmit={save} className="space-y-4">
        {locked ? <p className="rounded-lg bg-[var(--warn-soft)] px-3 py-2 text-sm text-[var(--warn-ink)]">{locked}</p> : null}
        <Field label="Name" autoFocus autoComplete="off" maxLength={100} required disabled={Boolean(locked)} value={name} onChange={(e) => setName(e.target.value)} />
        {!role ? (
          <SelectField
            label="Copy access from"
            hint={reduced ? "That role has more access than yours, so the copy is limited to your own." : undefined}
            value={from}
            onChange={(e) => {
              setFrom(e.target.value);
              setSet(complete(source(e.target.value), mine));
            }}
          >
            <option value="">Nothing (start empty)</option>
            {data.roles.map((r) => (
              <option key={r.key} value={r.key}>{r.name}</option>
            ))}
          </SelectField>
        ) : null}

        <fieldset disabled={Boolean(locked)}>
          <legend className="mb-1 text-xs font-medium text-[var(--ink-2)]">Records</legend>
          <p className="mb-2 text-xs text-[var(--ink-3)]">“Their own” means records assigned to them. “Their department” includes the units below it.</p>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[22rem] text-left text-xs">
              <thead className="text-[var(--ink-3)]">
                <tr>
                  <th scope="col" className="py-1 pr-2 font-semibold">Area</th>
                  <th scope="col" className="py-1 pr-2 font-semibold">View</th>
                  <th scope="col" className="py-1 font-semibold">Change</th>
                </tr>
              </thead>
              <tbody>
                {resources.map((resource) => (
                  <tr key={resource}>
                    <th scope="row" className="py-1 pr-2 font-medium">{resourceLabels[resource]}</th>
                    {(["read", "write"] as const).map((mode) => (
                      <td key={mode} className="py-1 pr-2">
                        <select
                          className="input"
                          aria-label={`${mode === "read" ? "View" : "Change"} ${resourceLabels[resource]}`}
                          value={set.resources[resource]![mode]}
                          onChange={(e) => change(resource, mode, e.target.value as Scope)}
                        >
                          {scopes
                            .filter((s) => mode === "read" || scopeRank(s) <= scopeRank(set.resources[resource]!.read))
                            .map((s) => (
                              <option key={s} value={s} disabled={scopeRank(s) > scopeRank(mine.resources[resource]?.[mode] ?? "none")}>{scopeLabels[s]}</option>
                            ))}
                        </select>
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </fieldset>

        <fieldset disabled={Boolean(locked)} className="space-y-2">
          <legend className="mb-1 text-xs font-medium text-[var(--ink-2)]">Also allowed to</legend>
          {(Object.keys(capabilityLabels) as Capability[]).map((c) => (
            <label key={c} className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                className="mt-1"
                checked={set.capabilities.includes(c)}
                disabled={!mine.capabilities.includes(c)}
                onChange={(e) => setSet({ ...set, capabilities: e.target.checked ? [...set.capabilities, c] : set.capabilities.filter((x) => x !== c) })}
              />
              <span>
                {capabilityLabels[c][0]}
                <span className="block text-xs text-[var(--ink-3)]">{capabilityLabels[c][1]}</span>
              </span>
            </label>
          ))}
        </fieldset>

        {!locked ? <p className="text-xs text-[var(--ink-3)]">You can only give access that you have yourself.</p> : null}
        <FormError message={error} />
        <div className="flex gap-2">
          {!locked ? <SubmitButton busy={busy} className="btn btn-primary">{role ? "Save" : "Create role"}</SubmitButton> : null}
          <button type="button" className="btn" onClick={onClose}>{locked ? "Close" : "Cancel"}</button>
        </div>
      </form>
    </Drawer>
  );
}
