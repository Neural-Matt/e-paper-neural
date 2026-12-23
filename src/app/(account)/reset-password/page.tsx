"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { AccountShell, Field, FormError, SubmitButton, unwrap, useSubmit, useUrlPart } from "@/components/account/AccountShell";
import { authClient } from "@/lib/auth-client";

export default function ResetPasswordPage() {
  const search = useUrlPart("search");
  const params = new URLSearchParams(search ?? "");
  const token = params.get("token");
  const [password, setPassword] = useState("");
  const [done, setDone] = useState(false);
  const { busy, error, run } = useSubmit();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!token) return;
    void run(async () => {
      unwrap(await authClient.resetPassword({ newPassword: password, token }));
      setPassword("");
      setDone(true);
    });
  };

  const askAgain = <Link href="/forgot-password" className="underline">Ask for a new link</Link>;

  return (
    <AccountShell title="Choose a new password" footer={<Link href="/sign-in" className="underline">Back to sign in</Link>}>
      {done ? (
        <p role="status" className="text-sm">
          Your password has been changed and you have been signed out everywhere. Sign in with the new password.
        </p>
      ) : search === null ? (
        <p className="text-sm text-[var(--ink-3)]">Loading…</p>
      ) : !token || params.has("error") ? (
        <>
          <FormError message="This reset link is not valid or has expired." />
          <p className="text-sm">{askAgain}</p>
        </>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <Field label="New password" hint="At least 12 characters." type="password" autoComplete="new-password" minLength={12} maxLength={128} required value={password} onChange={(e) => setPassword(e.target.value)} />
          <FormError message={error} />
          <SubmitButton busy={busy}>Change password</SubmitButton>
          {error ? <p className="text-sm">{askAgain}</p> : null}
        </form>
      )}
    </AccountShell>
  );
}
