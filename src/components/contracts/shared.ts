import type { discrepancies, listContracts, Period } from "@/server/contracts";
import type { Rating } from "@/server/kpis";
import type { WorkspacePayload } from "@/state/shared-sync";

// Shapes returned by GET /api/v1/contracts and /contracts/packs.
export interface PackContent {
  client: string; contract: string; ref: string; currency: string; from: string; to: string; summary: string;
  kpis: Array<{ name: string; unit: string; target: number; value: number | null; rating: Rating | null; period: string | null }>;
  delivery: Array<{ period: string; delivered: number | null; verified: boolean; invoiced?: number | null; paid?: number | null }>;
  issues: Array<{ ref: string; title: string; status: string }>;
}
export interface Pack { id: string; title: string; content: PackContent; createdAt: string; publishedAt: string | null; withdrawnAt: string | null }
export type ContractPeriod = Period & { issues: ReturnType<typeof discrepancies> };
export type Contract = Omit<Awaited<ReturnType<typeof listContracts>>[number], "packs" | "periods"> & { packs: Pack[]; periods: ContractPeriod[] };

export const statusLabels: Record<string, string> = { draft: "Draft", active: "Active", ended: "Ended", terminated: "Terminated" };
export const feeLabels: Record<string, string> = { fixed: "Fixed fee", variable: "Variable fee", mixed: "Fixed and variable" };

export const monthLabel = (month: string) => {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 15)).toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });
};

export const mayWriteContracts = (shared: WorkspacePayload) => (shared.member.permissions.resources.commercial?.write ?? "none") !== "none";
