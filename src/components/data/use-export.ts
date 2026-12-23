"use client";

import { useToast } from "@/components/ui/Toast";
import { api } from "@/state/shared-sync";
import { useDemoStore } from "@/state/demo-store";

/** In a shared workspace the server checks the permission and records the download first. In browser mode the data is the person's own. */
export function useExport() {
  const { shared } = useDemoStore();
  const { pushToast } = useToast();
  const run = async (what: { name: string; rows: number; trackerId?: string; clientReport?: string }, make: () => void | Promise<void>) => {
    try {
      if (shared) await api("/api/v1/exports", "POST", what);
      await make();
    } catch (error) {
      pushToast(error instanceof Error ? error.message : "The file could not be made.");
    }
  };
  return {
    allowed: !shared || shared.member.permissions.capabilities.includes("data.export"),
    run,
    /** Prints this page once the server agrees. PrintGuard hides pages printed any other way by people who may not export. */
    print: (name: string, extra: { trackerId?: string; clientReport?: string } = {}) =>
      run({ name: `Printed: ${name}`.slice(0, 200), rows: 0, ...extra }, () => {
        document.documentElement.dataset.print = "agreed";
        window.addEventListener("afterprint", () => delete document.documentElement.dataset.print, { once: true });
        window.print();
      }),
  };
}
