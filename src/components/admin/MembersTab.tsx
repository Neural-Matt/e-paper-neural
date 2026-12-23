"use client";

import { FormEvent, useState } from "react";
import { Field, FormError, SubmitButton, useSubmit } from "@/components/account/AccountShell";
import { InviteForm } from "@/components/admin/InviteForm";
import { EmptyRow, formatDate, indented, Member, SelectField, TableCard, TabProps, unitTree } from "@/components/admin/shared";
import { Drawer } from "@/components/ui/Drawer";
import { useToast } from "@/components/ui/Toast";
import { useDemoStore } from "@/state/demo-store";
import { assignable } from "@/server/permissions";
import { api } from "@/state/shared-sync";

const cell = "px-4 py-2.5 text-[var(--ink-2)]";

export function MembersTab({ data, reload }: TabProps) {
  const { shared } = useDemoStore();
  const { pushToast } = useToast();
  const { busy, error, run } = useSubmit();
  const [editing, setEditing] = useState<string | null>(null);
  if (!shared) return null;
  const { id: selfId, permissions: mine } = shared.member;
  const roleName = (key: string) => data.roles.find((r) => r.key === key)?.name ?? key;
  const unitName = (id: string | null) => data.units.find((u) => u.id === id)?.name ?? "—";
  const memberName = (id: string | null) => data.members.find((m) => m.id === id)?.name ?? "—";
  const manageable = (m: Member) => {
    const role = data.roles.find((r) => r.key === m.role);
    return !role || assignable(mine, role.permissions);
  };
  const edited = data.members.find((m) => m.id === editing);

  const setStatus = (member: Member, status: "active" | "suspended" | "removed") => {
    const reports = data.members.filter((m) => m.managerId === member.id).length;
    const effect = {
      active: `Reactivate ${member.name}? They will be able to open ${shared.tenant.name} again with the same role.`,
      suspended: `Suspend ${member.name}? They lose access to ${shared.tenant.name} until you reactivate them. Their records are kept.`,
      removed: `Remove ${member.name}? They lose access to ${shared.tenant.name} and leave the member list. Their records are kept. ${
        reports ? `The ${reports === 1 ? "person who reports" : `${reports} people who report`} to them will move to ${member.managerId ? memberName(member.managerId) : "no manager"}. ` : ""
      }You would need to invite them again to bring them back.`,
    }[status];
    if (!window.confirm(effect)) return;
    void run(async () => {
      await api("/api/v1/admin/members", "PATCH", { id: member.id, status });
      pushToast({ active: "Member reactivated", suspended: "Member suspended", removed: "Member removed" }[status]);
      await reload();
    });
  };

  const resetTwoStep = (member: Member) => {
    if (!window.confirm(`Reset two-step verification for ${member.name}? Check that it is really them who asked. They are signed out everywhere, and can then sign in with only their password until they set it up again.`)) return;
    void run(async () => {
      await api("/api/v1/admin/two-step", "DELETE", { id: member.id });
      pushToast("Two-step verification reset");
    });
  };

  const revoke = (id: string, email: string) => {
    if (!window.confirm(`Revoke the invitation to ${email}? Its link will stop working.`)) return;
    void run(async () => {
      await api("/api/v1/admin/invitations", "DELETE", { id });
      pushToast("Invitation revoked");
      await reload();
    });
  };

  return (
    <div className="space-y-5">
      <FormError message={error} />
      <TableCard title="Members" description="You cannot change your own role, department or status. Ask another administrator." head={["Name", "Email", "Role", "Department", "Manager", "Status", "Actions"]}>
        {data.members.map((m) => {
          const self = m.id === selfId;
          const allowed = manageable(m);
          const why = self ? "You cannot change your own status" : allowed ? undefined : "Their role has more access than yours";
          return (
            <tr key={m.id} className="border-t border-[var(--line)] row-hover">
              <th scope="row" className="px-4 py-2.5 font-medium">
                {m.name} {self ? <span className="chip">You</span> : null}
                {m.jobTitle ? <span className="block text-xs font-normal text-[var(--ink-3)]">{m.jobTitle}</span> : null}
              </th>
              <td className={cell}>{m.email}</td>
              <td className={cell}>{roleName(m.role)}</td>
              <td className={cell}>{unitName(m.orgUnitId)}</td>
              <td className={cell}>{memberName(m.managerId)}</td>
              <td className={cell}>
                <span className={m.status === "active" ? "chip chip-good" : "chip chip-warn"}>{m.status === "active" ? "Active" : "Suspended"}</span>
              </td>
              <td className={cell}>
                <div className="flex gap-1.5">
                  <button type="button" className="btn btn-sm" aria-label={`Edit ${m.name}`} disabled={busy || !allowed} title={allowed ? undefined : why} onClick={() => setEditing(m.id)}>Edit</button>
                  <button type="button" className="btn btn-sm" aria-label={`${m.status === "active" ? "Suspend" : "Reactivate"} ${m.name}`} disabled={busy || self || !allowed} title={why} onClick={() => setStatus(m, m.status === "active" ? "suspended" : "active")}>
                    {m.status === "active" ? "Suspend" : "Reactivate"}
                  </button>
                  <button type="button" className="btn btn-sm" aria-label={`Reset two-step verification for ${m.name}`} disabled={busy || self || !allowed || m.status !== "active"} title={why ?? "For someone who has lost their phone and backup codes"} onClick={() => resetTwoStep(m)}>Reset two-step</button>
                  <button type="button" className="btn btn-sm text-[var(--critical-ink)]" aria-label={`Remove ${m.name}`} disabled={busy || self || !allowed} title={why} onClick={() => setStatus(m, "removed")}>Remove</button>
                </div>
                {!self && !allowed ? <p className="mt-1 text-xs text-[var(--ink-3)]">{why}.</p> : null}
              </td>
            </tr>
          );
        })}
      </TableCard>

      <TableCard title="Pending invitations" head={["Name", "Email", "Role", "Department", "Expires", "Actions"]}>
        {data.invitations.map((i) => (
          <tr key={i.id} className="border-t border-[var(--line)] row-hover">
            <th scope="row" className="px-4 py-2.5 font-medium">{i.name}</th>
            <td className={cell}>{i.email}</td>
            <td className={cell}>{roleName(i.role)}</td>
            <td className={cell}>{unitName(i.orgUnitId)}</td>
            <td className={cell}>{formatDate(i.expiresAt)}</td>
            <td className={cell}>
              <button type="button" className="btn btn-sm" aria-label={`Revoke invitation to ${i.email}`} disabled={busy} onClick={() => revoke(i.id, i.email)}>Revoke</button>
            </td>
          </tr>
        ))}
        {data.invitations.length === 0 ? <EmptyRow columns={6}>No invitations are waiting.</EmptyRow> : null}
      </TableCard>

      <InviteForm data={data} reload={reload} mine={mine} />

      {edited ? <MemberDrawer key={edited.id} member={edited} data={data} reload={reload} onClose={() => setEditing(null)} /> : null}
    </div>
  );
}

function MemberDrawer({ member, data, reload, onClose }: TabProps & { member: Member; onClose: () => void }) {
  const { shared } = useDemoStore();
  const { pushToast } = useToast();
  const { busy, error, run } = useSubmit();
  const [jobTitle, setJobTitle] = useState(member.jobTitle);
  const [role, setRole] = useState(member.role);
  const [orgUnitId, setUnit] = useState(member.orgUnitId ?? "");
  const [managerId, setManager] = useState(member.managerId ?? "");
  const self = member.id === shared?.member.id;
  const selfHint = self ? "You cannot change your own. Ask another administrator." : undefined;
  const managers = data.members.filter((m) => m.id !== member.id && (m.status === "active" || m.id === member.managerId));

  const save = (event: FormEvent) => {
    event.preventDefault();
    // Only changed fields are sent, so an untouched field cannot overwrite someone else's edit.
    const change = {
      ...(jobTitle.trim() !== member.jobTitle && { jobTitle }),
      ...(role !== member.role && { role }),
      ...(orgUnitId !== (member.orgUnitId ?? "") && { orgUnitId: orgUnitId || null }),
      ...(managerId !== (member.managerId ?? "") && { managerId: managerId || null }),
    };
    if (!Object.keys(change).length) return onClose();
    void run(async () => {
      await api("/api/v1/admin/members", "PATCH", { id: member.id, ...change });
      pushToast("Member saved");
      await reload();
      onClose();
    });
  };

  return (
    <Drawer open onClose={onClose} title={member.name} subtitle={member.email}>
      <form onSubmit={save} className="space-y-4">
        <Field label="Job title" autoFocus autoComplete="off" maxLength={100} value={jobTitle} onChange={(e) => setJobTitle(e.target.value)} />
        <SelectField label="Role" disabled={self} hint={selfHint} value={role} onChange={(e) => setRole(e.target.value)}>
          {data.roles.map((r) => {
            const allowed = r.key === member.role || (shared ? assignable(shared.member.permissions, r.permissions) : false);
            return (
              <option key={r.key} value={r.key} disabled={!allowed}>{allowed ? r.name : `${r.name} (more access than yours)`}</option>
            );
          })}
        </SelectField>
        <SelectField label="Department" disabled={self} hint={selfHint} value={orgUnitId} onChange={(e) => setUnit(e.target.value)}>
          <option value="">No department</option>
          {unitTree(data.units).map(({ unit, depth }) => (
            <option key={unit.id} value={unit.id}>{indented(unit.name, depth)}</option>
          ))}
        </SelectField>
        <SelectField label="Manager" value={managerId} onChange={(e) => setManager(e.target.value)}>
          <option value="">No manager</option>
          {managers.map((m) => (
            <option key={m.id} value={m.id}>{m.status === "active" ? m.name : `${m.name} (suspended)`}</option>
          ))}
        </SelectField>
        <FormError message={error} />
        <div className="flex gap-2">
          <SubmitButton busy={busy} className="btn btn-primary">Save</SubmitButton>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
        </div>
      </form>
    </Drawer>
  );
}
