"use client";

import { FormEvent, useId, useState } from "react";
import { Field, FormError, postJson, SubmitButton, useSubmit } from "@/components/account/AccountShell";
import { defaultRoles } from "@/server/permissions";

export function MembersCard() {
  const roleId = useId();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("employee");
  const [invited, setInvited] = useState<{ email: string; link: string; emailed: boolean } | null>(null);
  const [copied, setCopied] = useState(false);
  const { busy, error, setError, run } = useSubmit();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setInvited(null);
    setCopied(false);
    void run(async () => {
      const result = await postJson<{ link: string; emailed: boolean }>("/api/v1/invitations", { name, email, role });
      setInvited({ email, link: result.link, emailed: result.emailed });
      setName("");
      setEmail("");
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
    <section id="members" className="card card-pad scroll-mt-28">
      <h3 className="text-sm font-semibold">Invite someone</h3>
      <p className="text-xs text-[var(--ink-3)]">They choose their own password from a link that works once and lasts 7 days.</p>
      <form onSubmit={submit} className="mt-4 grid gap-3 sm:grid-cols-3">
        {/* autoComplete is off because these are someone else's details. */}
        <Field label="Name" autoComplete="off" maxLength={100} required value={name} onChange={(e) => setName(e.target.value)} />
        <Field label="Email" type="email" autoComplete="off" required value={email} onChange={(e) => setEmail(e.target.value)} />
        <div>
          <label htmlFor={roleId} className="mb-1 block text-xs font-medium text-[var(--ink-2)]">
            Role
          </label>
          <select id={roleId} className="input" value={role} onChange={(e) => setRole(e.target.value)}>
            {defaultRoles.map((r) => (
              <option key={r.key} value={r.key}>
                {r.name}
              </option>
            ))}
          </select>
        </div>
        <div className="sm:col-span-3">
          <SubmitButton busy={busy} className="btn btn-primary">
            Create invitation
          </SubmitButton>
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
            <button type="button" className="btn" onClick={() => void copy(invited.link)}>
              Copy link
            </button>
          </div>
          <p role="status" className="text-xs text-[var(--good-ink)]">
            {copied ? "Link copied." : ""}
          </p>
        </div>
      ) : null}
    </section>
  );
}
