"use client";

import { FormEvent, useState } from "react";
import { FormError, SubmitButton, useSubmit } from "@/components/account/AccountShell";
import { LoadState } from "@/components/admin/shared";
import { useLoad } from "@/components/issues/shared";
import { useToast } from "@/components/ui/Toast";
import { api } from "@/state/shared-sync";

type Choice = { email: "on" | "off"; digest: "on" | "off" };

export function Preferences() {
  const { data, error, reload } = useLoad<{ preferences: Choice }>("/api/v1/preferences");
  return (
    <section aria-labelledby="preferences" className="card card-pad max-w-2xl">
      <h3 id="preferences" className="text-sm font-semibold">How you are told</h3>
      {data ? <PreferencesForm saved={data.preferences} /> : <LoadState error={error} retry={() => void reload()} />}
    </section>
  );
}

function PreferencesForm({ saved }: { saved: Choice }) {
  const [choice, setChoice] = useState(saved);
  const { busy, error, run } = useSubmit();
  const { pushToast } = useToast();
  const save = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      await api("/api/v1/preferences", "PUT", { email: choice.email, digest: choice.digest });
      pushToast("Preferences saved");
    });
  };
  const options: Array<[keyof Choice, string]> = [["email", "Email me routine notifications"], ["digest", "Send me the daily summary"]];
  return (
    <form onSubmit={save} className="mt-3 space-y-3">
      {options.map(([key, label]) => (
        <label key={key} className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={choice[key] === "on"} onChange={(e) => setChoice({ ...choice, [key]: e.target.checked ? "on" : "off" })} />
          {label}
        </label>
      ))}
      <p className="text-xs text-[var(--ink-3)]">Critical alerts are always emailed.</p>
      <FormError message={error} />
      <SubmitButton busy={busy} className="btn">Save preferences</SubmitButton>
    </form>
  );
}
