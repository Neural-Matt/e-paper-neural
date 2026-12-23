"use client";

import { useEffect, useState } from "react";
import { useToast } from "@/components/ui/Toast";
import type { CollectionKey, DemoDataBundle } from "@/data/types";
import type { PermissionSet } from "@/server/permissions";

interface StoredRecord { collection: CollectionKey; id: string; version: number; data: { id: string } & Record<string, unknown> }
export interface WorkspacePayload {
  mode: "shared";
  tenant: { id: string; name: string; currency: string; timezone: string };
  tenants: Array<{ id: string; name: string; role: string }>;
  user: { name: string; email: string; twoFactorEnabled: boolean };
  member: { id: string; role: string; roleName: string; permissions: PermissionSet };
  members: Array<{ id: string; name: string; email: string; role: string; department: string }>;
  units: Array<{ id: string; name: string; head: string | null }>;
  records: StoredRecord[];
  reviewed: string[];
}

const initials = (name: string) => name.split(/\s+/).map((p) => p[0]).join("").slice(0, 2).toUpperCase();

/** Rebuilds the shape the existing screens use from shared records. */
export function bundleFrom(payload: WorkspacePayload): DemoDataBundle {
  const of = (key: CollectionKey) => payload.records.filter((r) => r.collection === key).map((r) => r.data) as never[];
  const names = new Set(payload.members.map((m) => m.name.toLowerCase()));
  const contacts = (of("users") as Array<{ name?: string }>).filter((c) => !names.has((c.name ?? "").toLowerCase()));
  const units = payload.units.map((u) => ({ id: u.id, name: u.name, owner: u.head ?? "" }));
  const known = new Set(units.map((u) => u.name));
  const mentioned = [...new Set(payload.records.map((r) => r.data.department ?? r.data.businessArea))].filter((d): d is string => typeof d === "string" && d !== "" && !known.has(d));
  return {
    organisationName: payload.tenant.name,
    users: [...payload.members.map((m) => ({ id: `member:${m.id}`, name: m.name, role: m.role, email: m.email, department: m.department, initials: initials(m.name) })), ...(contacts as never[])],
    departments: [...units, ...mentioned.map((name) => ({ id: `named:${name}`, name, owner: "" }))],
    tasks: of("tasks"), actions: of("actions"), projects: of("projects"), opportunities: of("opportunities"), kpis: of("kpis"),
    financeMetrics: of("financeMetrics"), financeLedger: of("financeLedger"), receivables: of("receivables"),
    operationMetrics: of("operationMetrics"), dataSources: of("dataSources"), decisions: of("decisions"),
    healthDimensions: [],
    // History is not recorded yet, so trend charts stay empty instead of showing sample figures.
    charts: { revenueVsTarget: [], budgetVsActual: [], monthlyRevenue: [], kpiTrend: [] },
  };
}

export class RequestError extends Error {
  constructor(message: string, public status: number, public code?: string, public problems?: Array<{ row: number; errors: string[] }>) { super(message); }
}

export async function api<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const response = await fetch(path, { method, headers: body === undefined ? undefined : { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const json = (await response.json().catch(() => ({}))) as T & { ok?: boolean; error?: string; code?: string; problems?: Array<{ row: number; errors: string[] }> };
  if (!response.ok || json.ok === false) throw new RequestError(json.error ?? "Titan could not reach the server.", response.status, json.code, json.problems);
  return json;
}

const POLL_MS = 20_000;

interface Handlers {
  onRemote: (payload: WorkspacePayload) => void;
  pushToast: ReturnType<typeof useToast>["pushToast"];
}

/** One write queue per mounted workspace. Edits are sent one at a time, in order. */
function createSync(initial: WorkspacePayload | null) {
  let handlers: Handlers = { onRemote: () => undefined, pushToast: () => undefined };
  const versions = new Map<string, number>();
  const note = (r: StoredRecord) => versions.set(`${r.collection}/${r.id}`, r.version);
  initial?.records.forEach(note);
  let queue: Promise<void> = Promise.resolve();
  let pending = 0;
  let writes = 0;
  const reviewed = { sent: JSON.stringify(initial?.reviewed ?? []) };

  const failed = (error: unknown) => {
    if (error instanceof RequestError && error.status === 401) window.location.reload();
    handlers.pushToast(`Not saved: ${error instanceof Error ? error.message : "unknown error"}`, { tone: "error" });
  };
  async function refresh() {
    if (!initial || pending) return;
    const before = writes;
    const payload = await api<WorkspacePayload>("/api/v1/workspace");
    if (pending || writes !== before) return; // An edit happened meanwhile, so this copy is already old.
    versions.clear();
    payload.records.forEach(note);
    handlers.onRemote(payload);
  }
  function enqueue(task: () => Promise<void>) {
    if (!initial) return;
    pending++;
    writes++;
    queue = queue.then(async () => {
      let ok = true;
      try {
        await task();
      } catch (error) {
        ok = false;
        failed(error);
      }
      pending--;
      if (!ok) await refresh().catch(() => undefined);
    });
  }
  return {
    setHandlers: (next: Handlers) => {
      handlers = next;
    },
    refresh,
    put: (collection: CollectionKey, data: { id: string }) =>
      enqueue(async () => {
        const { record } = await api<{ record: StoredRecord }>("/api/v1/records", "PUT", { collection, data, expectedVersion: versions.get(`${collection}/${data.id}`) });
        note(record);
      }),
    putMany: (items: Array<{ collection: CollectionKey; data: { id: string } }>) => {
      if (!items.length) return;
      enqueue(async () => (await api<{ records: StoredRecord[] }>("/api/v1/records/import", "POST", { items })).records.forEach(note));
      enqueue(async () => void setTimeout(() => void refresh().catch(() => undefined), 0));
    },
    remove: (collection: CollectionKey, id: string) =>
      enqueue(async () => {
        await api("/api/v1/records", "DELETE", { collection, id });
        versions.delete(`${collection}/${id}`);
      }),
    saveReviewed: (ids: string[]) => {
      const next = JSON.stringify(ids);
      if (next === reviewed.sent) return;
      reviewed.sent = next;
      enqueue(async () => void (await api("/api/v1/state", "PUT", { key: "reviewed", value: ids.slice(-2000) })));
    },
  };
}

/**
 * Sends edits to the server and refreshes from it regularly.
 * The screen updates first; if the server refuses, the user is told and the server's version is restored.
 */
export function useSharedSync(initial: WorkspacePayload | null, onRemote: (payload: WorkspacePayload) => void) {
  const { pushToast } = useToast();
  const [sync] = useState(() => createSync(initial));
  useEffect(() => {
    sync.setHandlers({ onRemote, pushToast });
  });

  useEffect(() => {
    if (!initial) return;
    const run = () => {
      if (document.visibilityState === "visible") sync.refresh().catch((e) => { if (e instanceof RequestError && e.status === 401) window.location.reload(); });
    };
    const timer = window.setInterval(run, POLL_MS);
    window.addEventListener("focus", run);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", run);
    };
  }, [initial, sync]);
  return sync;
}
