"use client";

import { useToast } from "@/components/ui/Toast";
import { api } from "@/state/shared-sync";
import { useDemoStore } from "@/state/demo-store";

/** In a shared workspace the server checks the permission and records the download first. In browser mode the data is the person's own. */
export function useExport() {
  const { shared } = useDemoStore();
  const { pushToast } = useToast();
  return {
    allowed: !shared || shared.member.permissions.capabilities.includes("data.export"),
    run: async (what: { name: string; rows: number; trackerId?: string }, make: () => void | Promise<void>) => {
      try {
        if (shared) await api("/api/v1/exports", "POST", what);
        await make();
      } catch (error) {
        pushToast(error instanceof Error ? error.message : "The file could not be made.");
      }
    },
  };
}
