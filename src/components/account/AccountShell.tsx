"use client";

import { InputHTMLAttributes, ReactNode, useId, useState, useSyncExternalStore } from "react";
import { Loader2 } from "lucide-react";

export function AccountShell({ title, intro, children, footer }: { title: string; intro?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="mx-auto flex min-h-[70vh] w-full max-w-md flex-col justify-center py-8">
      <div className="card rise p-6 sm:p-8">
        <p className="kicker">Titan Brief</p>
        <h1 className="mt-2 font-serif text-2xl font-medium">{title}</h1>
        {intro ? <p className="mt-2 text-sm text-[var(--ink-3)]">{intro}</p> : null}
        <div className="mt-6 space-y-4">{children}</div>
      </div>
      {footer ? <div className="mt-4 text-center text-sm text-[var(--ink-2)]">{footer}</div> : null}
    </div>
  );
}

export function Field({ label, hint, ...input }: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-xs font-medium text-[var(--ink-2)]">
        {label}
      </label>
      <input {...input} id={id} aria-describedby={hint ? `${id}-hint` : undefined} className={`input ${input.className ?? ""}`} />
      {hint ? (
        <p id={`${id}-hint`} className="mt-1 text-xs text-[var(--ink-3)]">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export function FormError({ message }: { message: string | null }) {
  return message ? (
    <p role="alert" className="rounded-lg bg-[var(--critical-soft)] px-3 py-2 text-sm text-[var(--critical-ink)]">
      {message}
    </p>
  ) : null;
}

export function SubmitButton({ busy, children, className = "btn btn-primary w-full" }: { busy: boolean; children: ReactNode; className?: string }) {
  return (
    <button type="submit" className={className} disabled={busy}>
      {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
      {children}
    </button>
  );
}

/** Runs one request at a time and keeps the error to show. */
export function useSubmit() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, setError, run };
}

/** Unwraps a better-auth result, throwing the server's own error text. */
export function unwrap<T>(result: { data: T; error: null } | { data: null; error: { message?: string; statusText?: string } }): T {
  if (!result.error) return result.data as T;
  // Our own route errors use `error`; better-auth uses `message`.
  const { message, error, statusText } = result.error as { message?: string; error?: string; statusText?: string };
  throw new Error(message || error || statusText || "Something went wrong.");
}

export async function postJson<T>(url: string, body: unknown): Promise<T> {
  const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = (await response.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!response.ok || !data) throw new Error(data?.error || `Request failed (${response.status}).`);
  return data;
}

const subscribeToUrl = (onChange: () => void) => {
  window.addEventListener("hashchange", onChange);
  window.addEventListener("popstate", onChange);
  return () => {
    window.removeEventListener("hashchange", onChange);
    window.removeEventListener("popstate", onChange);
  };
};

/** The query string or fragment of the page address. Null while rendering on the server. */
export function useUrlPart(part: "search" | "hash") {
  return useSyncExternalStore<string | null>(subscribeToUrl, () => window.location[part], () => null);
}
