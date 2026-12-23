"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { AccountShell, Field, FormError, postJson, SubmitButton, unwrap, useSubmit } from "@/components/account/AccountShell";
import { authClient } from "@/lib/auth-client";

export default function SetupPage() {
  const [form, setForm] = useState({ setupCode: "", organisation: "", name: "", email: "", password: "" });
  const [requireMfa, setRequireMfa] = useState(true);
  const [created, setCreated] = useState(false);
  const { busy, error, run } = useSubmit();
  const bind = (key: keyof typeof form) => ({ value: form[key], onChange: (e: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: e.target.value })) });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      await postJson("/api/v1/onboarding", { kind: "create", ...form, requireMfa });
      // From here the organisation exists, so a failed sign-in must not offer to create it again.
      setCreated(true);
      unwrap(await authClient.signIn.email({ email: form.email, password: form.password }));
      // A full load on purpose: the app must start again with the new session.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign("/");
    });
  };

  return (
    <AccountShell
      title="Set up your organisation"
      intro={created ? undefined : "You will be its first administrator."}
      footer={<Link href="/sign-in" className="underline">Already have an account? Sign in</Link>}
    >
      {created ? (
        <>
          <p role="status" className="text-sm">
            Your organisation has been created.
          </p>
          <FormError message={error} />
          {error ? (
            <Link href="/sign-in" className="btn btn-primary w-full">
              Sign in
            </Link>
          ) : (
            <p className="text-sm text-[var(--ink-3)]">Signing you in…</p>
          )}
        </>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <Field label="Setup code" hint="Ask whoever runs this server." type="password" autoComplete="off" maxLength={200} required {...bind("setupCode")} />
          <Field label="Organisation" autoComplete="organization" maxLength={200} required {...bind("organisation")} />
          <Field label="Your name" autoComplete="name" maxLength={100} required {...bind("name")} />
          <Field label="Email" type="email" autoComplete="email" required {...bind("email")} />
          <Field label="Password" hint="At least 12 characters." type="password" autoComplete="new-password" minLength={12} maxLength={128} required {...bind("password")} />
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-1" checked={requireMfa} onChange={(e) => setRequireMfa(e.target.checked)} />
            <span>
              Require two-step sign-in for everyone
              <span className="block text-xs text-[var(--ink-3)]">Recommended. Each person, including you, needs an authenticator app on their phone. You can change this later in Administration.</span>
            </span>
          </label>
          <FormError message={error} />
          <SubmitButton busy={busy}>Create organisation</SubmitButton>
        </form>
      )}
    </AccountShell>
  );
}
