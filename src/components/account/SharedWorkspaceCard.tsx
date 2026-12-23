"use client";

import { Upload } from "lucide-react";
import { useState } from "react";
import type { DemoDataBundle } from "@/data/types";
import { recordsIn, useDemoStore } from "@/state/demo-store";
import { api } from "@/state/shared-sync";
import { useToast } from "@/components/ui/Toast";

const BROWSER_KEY = "titan-brief-workspace-v2";

function browserData(): DemoDataBundle | null {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(BROWSER_KEY) ?? "null") as DemoDataBundle | null;
    return parsed && Array.isArray(parsed.actions) ? parsed : null;
  } catch {
    return null;
  }
}

/** Switches organisation, and copies records saved in this browser before shared mode was turned on. */
export function SharedWorkspaceCard() {
  const { shared } = useDemoStore();
  const { pushToast } = useToast();
  const [local] = useState(browserData);
  const [busy, setBusy] = useState(false);
  if (!shared) return null;
  const items = local ? recordsIn(local) : [];
  const canImport = shared.member.permissions.capabilities.includes("data.import");
  if (shared.tenants.length < 2 && !(items.length && canImport)) return null;

  const copy = async () => {
    if (!window.confirm(`Copy ${items.length} records from this browser into ${shared.tenant.name}? This browser's copy may include sample data. Records with the same id will be updated.`)) return;
    setBusy(true);
    try {
      await api("/api/v1/records/import", "POST", { items });
      // The browser copy is kept, so nothing is lost if the wrong data was copied.
      window.location.reload();
    } catch (error) {
      setBusy(false);
      pushToast(`Nothing was copied: ${error instanceof Error ? error.message : "unknown error"}`, { tone: "error" });
    }
  };

  return (
    <section className="card card-pad scroll-mt-28 space-y-4">
      <h3 className="text-sm font-semibold">Shared workspace</h3>
      {shared.tenants.length > 1 ? (
        <label className="block max-w-sm">
          <span className="mb-1 block text-xs font-medium text-[var(--ink-2)]">Organisation</span>
          <select
            className="input"
            value={shared.tenant.id}
            onChange={async (e) => {
              try {
                await api("/api/v1/session", "POST", { tenantId: e.target.value });
                // A full reload clears the previous organisation's data from memory.
                window.location.reload();
              } catch (error) {
                pushToast(error instanceof Error ? error.message : "Could not switch", { tone: "error" });
              }
            }}
          >
            {shared.tenants.map((t) => (
              <option key={t.id} value={t.id}>{t.name}</option>
            ))}
          </select>
        </label>
      ) : null}
      {items.length && canImport ? (
        <div>
          <p className="mb-2 text-xs text-[var(--ink-3)]">This browser still holds {items.length} records from before you signed in.</p>
          <button className="btn" disabled={busy} onClick={() => void copy()}>
            <Upload className="h-4 w-4" /> {busy ? "Copying..." : "Copy them to this organisation"}
          </button>
        </div>
      ) : null}
    </section>
  );
}
