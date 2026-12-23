"use client";

import { TextareaHTMLAttributes, useCallback, useEffect, useId, useState } from "react";
import type { Flag } from "@/server/flags";
import type { Severity } from "@/server/policy";
import { api } from "@/state/shared-sync";

/** A row of GET /api/v1/issues. Dates arrive as text. */
export type Issue = Omit<Flag, "tenant_id" | "implicated"> & {
  implicated?: string[];
  reporter: string;
  owner: string | null;
  escalateTo: string | null;
  related_title: string | null;
  ackBreached: boolean;
  resolveBreached: boolean;
  nearBreach: boolean;
  escalated: boolean;
  mine: { owner: boolean; reporter: boolean; handler: boolean };
};

export const severities: Severity[] = ["P1", "P2", "P3", "P4"];
export const severityLabels: Record<Severity, string> = { P1: "Critical", P2: "High", P3: "Medium", P4: "Low" };
export const severityChip = (s: Severity) => (s === "P1" ? "chip chip-critical" : s === "P2" ? "chip chip-warn" : "chip");

const statusLabels: Record<string, string> = {
  raised: "Not acknowledged", acknowledged: "Acknowledged", in_progress: "In progress",
  resolved: "Waiting to be checked", closed: "Closed", accepted: "Risk accepted",
};
export const statusLabel = (status: string) => statusLabels[status] ?? status;

export const isOpen = (i: Issue) => !["closed", "accepted"].includes(i.status);
export const isWorking = (i: Issue) => ["raised", "acknowledged", "in_progress"].includes(i.status);
export const isLate = (i: Issue) => i.ackBreached || i.resolveBreached;

export function formatWhen(value: string, timeZone?: string) {
  return new Date(value).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone });
}

/** Loads one address, and again on request. A null address loads nothing. */
export function useLoad<T>(path: string | null) {
  const [loaded, setLoaded] = useState<{ data: T; at: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(
    () =>
      path === null
        ? Promise.resolve()
        : api<T>(path).then(
            (data) => {
              setLoaded({ data, at: Date.now() });
              setError(null);
            },
            (caught: Error) => setError(caught.message),
          ),
    [path],
  );
  useEffect(() => {
    void reload();
  }, [reload]);
  /** `at` is when the data arrived. */
  return { data: loaded?.data ?? null, at: loaded?.at ?? 0, error, reload };
}

export function TextArea({ label, hint, ...area }: TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string; hint?: string }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-xs font-medium text-[var(--ink-2)]">{label}</label>
      <textarea rows={3} {...area} id={id} aria-describedby={hint ? `${id}-hint` : undefined} className="input" />
      {hint ? <p id={`${id}-hint`} className="mt-1 text-xs text-[var(--ink-3)]">{hint}</p> : null}
    </div>
  );
}
