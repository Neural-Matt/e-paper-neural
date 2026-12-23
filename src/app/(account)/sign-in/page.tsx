"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { AccountShell, Field, FormError, SubmitButton, unwrap, useSubmit } from "@/components/account/AccountShell";
import { authClient } from "@/lib/auth-client";

/** Only a path on this site: never an absolute or protocol-relative address. */
function nextPath() {
  const next = new URLSearchParams(window.location.search).get("next");
  // Browsers drop tabs and newlines from addresses, which could turn "/\t/host" into "//host".
  if (!next || !/^\/(?![/\\])/.test(next) || /[\u0000-\u001f\u007f]/.test(next)) return "/";
  return next;
}

export default function SignInPage() {
  const [step, setStep] = useState<"password" | "totp" | "backup">("password");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const { busy, error, setError, run } = useSubmit();

  // A full page load, so that the app starts again with the new session.
  const finish = () => window.location.assign(nextPath());

  const signIn = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      const data = unwrap(await authClient.signIn.email({ email, password }));
      if (data && "twoFactorRedirect" in data && data.twoFactorRedirect) {
        setPassword("");
        setStep("totp");
      } else finish();
    });
  };

  const verify = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      if (step === "backup") unwrap(await authClient.twoFactor.verifyBackupCode({ code: code.trim() }));
      else unwrap(await authClient.twoFactor.verifyTotp({ code: code.replace(/\s/g, "") }));
      finish();
    });
  };

  const goTo = (next: typeof step) => {
    setStep(next);
    setCode("");
    setError(null);
  };

  if (step === "password")
    return (
      <AccountShell title="Sign in" footer={<Link href="/forgot-password" className="underline">Forgotten your password?</Link>}>
        <form onSubmit={signIn} className="space-y-4">
          <Field key="email" label="Email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
          <Field key="password" label="Password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          <FormError message={error} />
          <SubmitButton busy={busy}>Sign in</SubmitButton>
        </form>
      </AccountShell>
    );

  const backup = step === "backup";
  return (
    <AccountShell title="Two-step verification" intro={backup ? "Enter one of your backup codes. Each code works once." : "Enter the code from your authenticator app."}>
      <form onSubmit={verify} className="space-y-4">
        <Field
          key={step}
          label={backup ? "Backup code" : "6-digit code"}
          inputMode={backup ? "text" : "numeric"}
          autoComplete={backup ? "off" : "one-time-code"}
          spellCheck={false}
          autoFocus
          required
          className="font-mono"
          value={code}
          onChange={(e) => setCode(e.target.value)}
        />
        <FormError message={error} />
        <SubmitButton busy={busy}>Verify</SubmitButton>
      </form>
      <div className="flex flex-wrap justify-between gap-2">
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => goTo(backup ? "totp" : "backup")}>
          {backup ? "Use your authenticator app" : "Use a backup code"}
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => goTo("password")}>
          Start again
        </button>
      </div>
    </AccountShell>
  );
}
