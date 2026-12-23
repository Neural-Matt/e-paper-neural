"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { Field, FormError, SubmitButton, unwrap, useSubmit } from "@/components/account/AccountShell";
import { authClient } from "@/lib/auth-client";

export function SecuritySettingsCard() {
  const { data: session, isPending, error } = authClient.useSession();

  return (
    <section id="security" className="card card-pad scroll-mt-28">
      <h3 className="text-sm font-semibold">Security</h3>
      {isPending ? (
        <p className="mt-2 text-xs text-[var(--ink-3)]">Loading…</p>
      ) : !session ? (
        <div className="mt-2 space-y-2">
          <FormError message={error ? error.message || error.statusText || "Could not check your session." : null} />
          <p className="text-sm">
            <Link href="/sign-in?next=/settings" className="underline">
              Sign in
            </Link>{" "}
            to manage your account security.
          </p>
        </div>
      ) : (
        <>
          <p className="text-xs text-[var(--ink-3)]">Signed in as {session.user.email}.</p>
          <TwoStep enabled={Boolean((session.user as { twoFactorEnabled?: boolean | null }).twoFactorEnabled)} />
          <ChangePassword email={session.user.email} />
          <SignOut />
        </>
      )}
    </section>
  );
}

function TwoStep({ enabled }: { enabled: boolean }) {
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  // Held only in memory, and dropped as soon as setup is finished or cancelled.
  const [setup, setSetup] = useState<{ uri: string; backupCodes: string[]; verified: boolean } | null>(null);
  const { busy, error, setError, run } = useSubmit();

  const close = () => {
    setSetup(null);
    setCode("");
    setError(null);
  };

  const start = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      const data = unwrap(await authClient.twoFactor.enable({ password }));
      if (!data || !("totpURI" in data)) throw new Error("The server did not return an authenticator key.");
      setPassword("");
      setSetup({ uri: data.totpURI, backupCodes: data.backupCodes, verified: false });
    });
  };

  const confirm = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      unwrap(await authClient.twoFactor.verifyTotp({ code: code.replace(/\s/g, "") }));
      setCode("");
      setSetup((s) => s && { ...s, verified: true });
    });
  };

  const disable = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      unwrap(await authClient.twoFactor.disable({ password }));
      setPassword("");
    });
  };

  const on = setup ? setup.verified : enabled;

  return (
    <div className="mt-4 border-t border-[var(--line)] pt-4">
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="text-sm font-medium">Two-step verification</h4>
        <span className={on ? "chip chip-good" : "chip"}>{on ? "On" : "Off"}</span>
      </div>

      {setup?.verified ? (
        <div className="mt-3 space-y-3">
          <p role="status" className="text-sm">
            Two-step verification is on. Save these backup codes somewhere safe: they are shown only once, and each one works once.
          </p>
          <ul className="grid grid-cols-2 gap-1 rounded-lg bg-[var(--surface-2)] p-3 font-mono text-sm">
            {setup.backupCodes.map((backupCode) => (
              <li key={backupCode}>{backupCode}</li>
            ))}
          </ul>
          <button type="button" className="btn" onClick={close}>
            I have saved these codes
          </button>
        </div>
      ) : setup ? (
        <form onSubmit={confirm} className="mt-3 max-w-md space-y-3">
          <p className="text-sm">Add a new account in your authenticator app using this key, then enter the 6-digit code it shows.</p>
          <Field label="Secret key" readOnly className="font-mono" value={new URL(setup.uri).searchParams.get("secret") ?? ""} onFocus={(e) => e.target.select()} />
          <Field label="Setup address (otpauth)" readOnly className="font-mono" value={setup.uri} onFocus={(e) => e.target.select()} />
          <Field label="6-digit code" inputMode="numeric" autoComplete="one-time-code" required value={code} onChange={(e) => setCode(e.target.value)} />
          <FormError message={error} />
          <div className="flex gap-2">
            <SubmitButton busy={busy} className="btn btn-primary">
              Confirm code
            </SubmitButton>
            <button type="button" className="btn btn-ghost" onClick={close}>
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <form onSubmit={enabled ? disable : start} className="mt-3 max-w-md space-y-3">
          <p className="text-xs text-[var(--ink-3)]">
            {enabled ? "Enter your password to turn it off." : "Ask for a code from an authenticator app when you sign in. Enter your password to begin."}
          </p>
          <Field label="Password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          <FormError message={error} />
          <SubmitButton busy={busy} className="btn">
            {enabled ? "Turn off" : "Turn on"}
          </SubmitButton>
        </form>
      )}
    </div>
  );
}

function ChangePassword({ email }: { email: string }) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [done, setDone] = useState(false);
  const { busy, error, run } = useSubmit();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setDone(false);
    void run(async () => {
      unwrap(await authClient.changePassword({ currentPassword, newPassword, revokeOtherSessions: true }));
      setCurrentPassword("");
      setNewPassword("");
      setDone(true);
    });
  };

  return (
    <form onSubmit={submit} className="mt-4 max-w-md space-y-3 border-t border-[var(--line)] pt-4">
      <h4 className="text-sm font-medium">Change password</h4>
      <p className="text-xs text-[var(--ink-3)]">This signs you out on your other devices.</p>
      {/* Lets password managers attach the new password to the right account. */}
      <input type="email" autoComplete="username" value={email} readOnly hidden />
      <Field label="Current password" type="password" autoComplete="current-password" required value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} />
      <Field label="New password" hint="At least 12 characters." type="password" autoComplete="new-password" minLength={12} maxLength={128} required value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
      <FormError message={error} />
      <SubmitButton busy={busy} className="btn">
        Change password
      </SubmitButton>
      {done ? (
        <p role="status" className="text-sm text-[var(--good-ink)]">
          Password changed.
        </p>
      ) : null}
    </form>
  );
}

function SignOut() {
  const { busy, error, run } = useSubmit();
  return (
    <div className="mt-4 space-y-3 border-t border-[var(--line)] pt-4">
      <FormError message={error} />
      <button
        type="button"
        className="btn"
        disabled={busy}
        onClick={() =>
          void run(async () => {
            unwrap(await authClient.signOut());
            // A full load on purpose: it drops everything the signed-in app held in memory.
            // eslint-disable-next-line @next/next/no-location-assign-relative-destination
            window.location.assign("/sign-in");
          })
        }
      >
        Sign out
      </button>
    </div>
  );
}
