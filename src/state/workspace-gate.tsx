"use client";

import { usePathname, useRouter } from "next/navigation";
import { ReactNode, useCallback, useEffect, useState } from "react";
import { SecuritySettingsCard } from "@/components/account/SecuritySettingsCard";
import { AppShell } from "@/components/layout/AppShell";
import { CalendarProvider } from "@/state/calendar";
import { DemoStoreProvider } from "@/state/demo-store";
import { RemindersProvider } from "@/state/reminders";
import type { WorkspacePayload } from "@/state/shared-sync";

const accountPaths = ["/sign-in", "/forgot-password", "/reset-password", "/setup", "/join"];
type State = { kind: "loading" } | { kind: "mfa" } | { kind: "error"; message: string } | { kind: "ready"; payload: WorkspacePayload | null };

/** Decides between shared mode (company database, sign-in required) and the original single-browser mode. */
export function WorkspaceGate({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const isAccount = accountPaths.includes(pathname);
  const [state, setState] = useState<State>({ kind: "loading" });

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/v1/workspace");
      const json = (await response.json()) as (WorkspacePayload | { mode: "browser" }) & { code?: string; error?: string };
      if (response.ok) return setState({ kind: "ready", payload: json.mode === "shared" ? json : null });
      if (response.status === 401) return router.replace(`/sign-in?next=${encodeURIComponent(window.location.pathname + window.location.search)}`);
      setState(json.code === "mfa_required" ? { kind: "mfa" } : { kind: "error", message: json.error ?? "Something went wrong." });
    } catch {
      setState({ kind: "error", message: "Titan could not reach the server. Check your connection." });
    }
  }, [router]);

  const ready = state.kind === "ready";
  useEffect(() => {
    // Fetching on entry is the point of the gate; state is only set once the reply arrives.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (!isAccount && !ready) void load();
  }, [isAccount, ready, load]);

  if (isAccount) return children;
  if (state.kind === "ready") {
    return (
      <DemoStoreProvider key={state.payload ? `${state.payload.tenant.id}/${state.payload.member.id}` : "browser"} initial={state.payload}>
        <CalendarProvider>
          <RemindersProvider>
            <AppShell>{children}</AppShell>
          </RemindersProvider>
        </CalendarProvider>
      </DemoStoreProvider>
    );
  }
  return (
    <main className="flex min-h-screen items-center justify-center bg-[var(--background)] p-4">
      {state.kind === "loading" ? (
        <div className="flex items-center gap-3 text-sm text-[var(--ink-3)]" role="status">
          <span className="h-2 w-2 animate-pulse rounded-full bg-[var(--accent)]" /> Preparing your briefing...
        </div>
      ) : state.kind === "mfa" ? (
        <div className="w-full max-w-xl space-y-4">
          <p className="text-sm text-[var(--ink-2)]">Your organisation requires two-step verification. Turn it on to continue.</p>
          <SecuritySettingsCard />
          <button className="btn btn-primary" onClick={() => void load()}>Continue</button>
        </div>
      ) : (
        <div className="card card-pad max-w-md space-y-3" role="alert">
          <p className="text-sm">{state.message}</p>
          <button className="btn" onClick={() => void load()}>Try again</button>
        </div>
      )}
    </main>
  );
}
