"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { AccountShell, Field, FormError, postJson, SubmitButton, unwrap, useSubmit, useUrlPart } from "@/components/account/AccountShell";
import { authClient } from "@/lib/auth-client";

export default function JoinPage() {
  // The token stays in the fragment, which browsers never send to the server.
  const hash = useUrlPart("hash");
  const token = hash?.slice(1) ?? "";
  const [password, setPassword] = useState("");
  const [email, setEmail] = useState<string | null>(null);
  const [existing, setExisting] = useState(false);
  const [signInEmail, setSignInEmail] = useState("");
  const { busy, error, run } = useSubmit();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      if (existing) {
        const session = unwrap(await authClient.signIn.email({ email: signInEmail, password }));
        if (session && "twoFactorRedirect" in session && session.twoFactorRedirect) throw new Error("Your account uses two-step verification. Sign in first, then open this invitation link again.");
        await postJson("/api/v1/invitations/accept", { token });
        window.location.replace("/");
        return;
      }
      const joined = await postJson<{ email: string }>("/api/v1/onboarding", { kind: "accept", token, password });
      // The invitation is now used up, so a failed sign-in must not offer to accept it again.
      setEmail(joined.email);
      unwrap(await authClient.signIn.email({ email: joined.email, password }));
      window.location.replace("/");
    });
  };

  return (
    <AccountShell
      title="Accept your invitation"
      intro={email || !token ? undefined : "Choose a password to create your account."}
      footer={<Link href="/sign-in" className="underline">Already have an account? Sign in</Link>}
    >
      {email ? (
        <>
          <p role="status" className="text-sm">
            Your account is ready. Your email is <strong>{email}</strong>.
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
      ) : hash === null ? (
        <p className="text-sm text-[var(--ink-3)]">Loading…</p>
      ) : !token ? (
        <FormError message="This invitation link is incomplete. Open the full link you were sent." />
      ) : (
        <form onSubmit={submit} className="space-y-4">
          {existing ? <Field label="Email" type="email" autoComplete="username" required value={signInEmail} onChange={(e) => setSignInEmail(e.target.value)} /> : null}
          <Field label="Password" hint={existing ? undefined : "At least 12 characters."} type="password" autoComplete={existing ? "current-password" : "new-password"} minLength={existing ? undefined : 12} maxLength={128} required value={password} onChange={(e) => setPassword(e.target.value)} />
          <FormError message={error} />
          <SubmitButton busy={busy}>{existing ? "Sign in and join" : "Join"}</SubmitButton>
          <button type="button" className="btn btn-ghost w-full" onClick={() => setExisting((v) => !v)}>
            {existing ? "I need a new account" : "I already have a Titan account"}
          </button>
        </form>
      )}
    </AccountShell>
  );
}
