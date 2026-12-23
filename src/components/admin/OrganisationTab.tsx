"use client";

import { FormEvent, useState } from "react";
import { Field, FormError, SubmitButton, useSubmit } from "@/components/account/AccountShell";
import { SelectField, TabProps, Tenant } from "@/components/admin/shared";
import { useToast } from "@/components/ui/Toast";
import { useDemoStore } from "@/state/demo-store";
import { api } from "@/state/shared-sync";

export function OrganisationTab({ data, reload }: TabProps) {
  // Remounts when the saved settings change, so the form always starts from them.
  return <OrganisationForm key={JSON.stringify(data.tenant)} tenant={data.tenant} reload={reload} />;
}

function OrganisationForm({ tenant, reload }: { tenant: Tenant; reload: () => Promise<void> }) {
  const { shared } = useDemoStore();
  const { pushToast } = useToast();
  const { busy, error, run } = useSubmit();
  const [form, setForm] = useState(tenant);
  const zones = Intl.supportedValuesOf("timeZone");
  if (!zones.includes(tenant.timezone)) zones.unshift(tenant.timezone);
  const needsOwnMfa = !shared?.user.twoFactorEnabled && !form.requireMfa;

  const save = (event: FormEvent) => {
    event.preventDefault();
    const { name, currency, timezone, requireMfa, emailDetails } = form;
    void run(async () => {
      await api("/api/v1/admin/tenant", "PATCH", { name, currency, timezone, requireMfa, emailDetails });
      pushToast("Organisation settings saved");
      await reload();
    });
  };

  return (
    <section className="card card-pad max-w-2xl">
      <h3 className="text-sm font-semibold">Organisation</h3>
      <form onSubmit={save} className="mt-4 space-y-4">
        <Field label="Name" autoComplete="off" maxLength={100} required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Currency" autoComplete="off" required maxLength={3} pattern="[A-Z]{3}" title="Three letters, such as ZMW" hint="Three-letter code, such as ZMW." value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value.toUpperCase() })} />
          <SelectField label="Time zone" value={form.timezone} onChange={(e) => setForm({ ...form, timezone: e.target.value })}>
            {zones.map((z) => (
              <option key={z} value={z}>{z}</option>
            ))}
          </SelectField>
        </div>
        <Toggle
          label="Require two-step verification"
          hint={needsOwnMfa ? "Turn it on for yourself first (Settings, Security), or you would be locked out." : "Everyone must set it up before they can open the workspace."}
          checked={form.requireMfa}
          disabled={needsOwnMfa}
          onChange={(requireMfa) => setForm({ ...form, requireMfa })}
        />
        <Toggle
          label="Include details in emails"
          hint="On: reminder emails say what the item is, so people can act without signing in. Inboxes sit outside Titan's permissions, so anyone who can read or forward the email sees it. Off: emails carry no record details."
          checked={form.emailDetails}
          onChange={(emailDetails) => setForm({ ...form, emailDetails })}
        />
        <FormError message={error} />
        <SubmitButton busy={busy} className="btn btn-primary">Save settings</SubmitButton>
      </form>
    </section>
  );
}

function Toggle({ label, hint, checked, disabled, onChange }: { label: string; hint: string; checked: boolean; disabled?: boolean; onChange: (value: boolean) => void }) {
  return (
    <label className="flex items-start gap-2 text-sm">
      <input type="checkbox" className="mt-1" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span>
        {label}
        <span className="block text-xs text-[var(--ink-3)]">{hint}</span>
      </span>
    </label>
  );
}
