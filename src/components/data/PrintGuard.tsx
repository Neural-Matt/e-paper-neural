"use client";

import { useEffect, useState } from "react";
import { api } from "@/state/shared-sync";
import { useDemoStore } from "@/state/demo-store";

/**
 * Marks every printed page with who printed it, logs printing from the browser's own menu, and prints a notice instead
 * for people whose role does not include exporting. Nothing can stop a photo or a screenshot; this makes copies traceable.
 */
export function PrintGuard() {
  const { shared } = useDemoStore();
  const [at, setAt] = useState("");
  const allowed = Boolean(shared?.member.permissions.capabilities.includes("data.export"));
  useEffect(() => {
    if (!shared) return;
    const before = () => {
      setAt(new Date().toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" }));
      if (allowed && document.documentElement.dataset.print !== "agreed") void api("/api/v1/exports", "POST", { name: `Printed: ${window.location.pathname}`.slice(0, 200), rows: 0 }).catch(() => {});
    };
    window.addEventListener("beforeprint", before);
    return () => window.removeEventListener("beforeprint", before);
  }, [shared, allowed]);
  if (!shared) return null;
  return (
    <>
      <p className="print-stamp">Printed by {shared.user.name}, {shared.tenant.name}{at ? `, ${at}` : ""}</p>
      {allowed ? null : <p className="print-refused">Your role does not include printing or exporting. If this page has a Print button, use that.</p>}
    </>
  );
}
