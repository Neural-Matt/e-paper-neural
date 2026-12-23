"use client";

import { FormEvent, useState } from "react";
import { Field, FormError, SubmitButton, useSubmit } from "@/components/account/AccountShell";
import { indented, SelectField, TabProps, unitTree } from "@/components/admin/shared";
import { assignable, type PermissionSet } from "@/server/permissions";
import { api } from "@/state/shared-sync";

export function InviteForm({ data, reload, mine }: TabProps & { mine: PermissionSet }) {
  const offered = data.roles.filter((r) => assignable(mine, r.permissions));
  const fallback = offered.find((r) => r.key === "employee")?.key ?? offered[0]?.key ?? "";
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [chosen, setRole] = useState("");
  const [unit, setUnit] = useState("");
  const [invited, setInvited] = useState<{ email: string; link: string; emailed: boolean } | null>(null);
  const [copied, setCopied] = useState(false);
  const { busy, error, setError, run } = useSubmit();
  const role = offered.some((r) => r.key === chosen) ? chosen : fallback;
  const orgUnitId = data.units.some((u) => u.id === unit) ? unit : "";

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setInvited(null);
    setCopied(false);
    void run(async () => {
      const result = await api<{ link: string; emailed: boolean }>("/api/v1/invitations", "POST", { name, email, role, orgUnitId: orgUnitId || undefined });
      setInvited({ email, link: result.link, emailed: result.emailed });
      setName("");
      setEmail("");
      await reload();
    });
  };

  const copy = async (link: string) => {
    try {
      await navigator.clipboard.writeText(link);
      setError(null);
      setCopied(true);
    } catch {
      setError("Could not copy. Select the link and copy it yourself.");
    }
  };

  return (
    <section className="card card-pad">
      <h3 className="text-sm font-semibold">Invite someone</h3>
      <p className="text-xs text-[var(--ink-3)]">They choose their own password from a link that works once and lasts 7 days.</p>
      <form onSubmit={submit} className="mt-4 grid gap-3 sm:grid-cols-2">
        {/* autoComplete is off because these are someone else's details. */}
        <Field label="Name" autoComplete="off" maxLength={100} required value={name} onChange={(e) => setName(e.target.value)} />
        <Field label="Email" type="email" autoComplete="off" required value={email} onChange={(e) => setEmail(e.target.value)} />
        <SelectField label="Role" required value={role} onChange={(e) => setRole(e.target.value)}>
          {offered.map((r) => (
            <option key={r.key} value={r.key}>{r.name}</option>
          ))}
        </SelectField>
        <SelectField label="Department" value={orgUnitId} onChange={(e) => setUnit(e.target.value)}>
          <option value="">No department</option>
          {unitTree(data.units).map(({ unit: u, depth }) => (
            <option key={u.id} value={u.id}>{indented(u.name, depth)}</option>
          ))}
        </SelectField>
        <div className="sm:col-span-2">
          <SubmitButton busy={busy} className="btn btn-primary">Create invitation</SubmitButton>
        </div>
      </form>
      <div className="mt-3">
        <FormError message={error} />
      </div>
      {invited ? (
        <div className="mt-3 space-y-2 rounded-xl border border-[var(--line)] p-3">
          <p role="status" className="text-sm">
            {invited.emailed ? `Invitation emailed to ${invited.email}.` : `No email was sent. Copy this link and send it to ${invited.email} yourself.`}
          </p>
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-0 flex-1">
              <Field label="Invitation link" readOnly className="font-mono" value={invited.link} onFocus={(e) => e.target.select()} />
            </div>
            <button type="button" className="btn" onClick={() => void copy(invited.link)}>Copy link</button>
          </div>
          <p role="status" className="text-xs text-[var(--good-ink)]">{copied ? "Link copied." : ""}</p>
        </div>
      ) : null}
    </section>
  );
}
