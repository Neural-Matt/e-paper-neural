"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { AccountShell, Field, FormError, SubmitButton, unwrap, useSubmit } from "@/components/account/AccountShell";
import { authClient } from "@/lib/auth-client";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [done, setDone] = useState(false);
  const { busy, error, run } = useSubmit();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      unwrap(await authClient.requestPasswordReset({ email, redirectTo: "/reset-password" }));
      setDone(true);
    });
  };

  return (
    <AccountShell
      title="Forgotten password"
      intro={done ? undefined : "Enter your email and we will send a link to choose a new password."}
      footer={<Link href="/sign-in" className="underline">Back to sign in</Link>}
    >
      {done ? (
        <p role="status" className="text-sm">
          If there is an account for that address, we will try to email it a reset link. The link lasts one hour. If nothing arrives, check your spam folder or ask your administrator.
        </p>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <Field label="Email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          <FormError message={error} />
          <SubmitButton busy={busy}>Send reset link</SubmitButton>
        </form>
      )}
    </AccountShell>
  );
}
