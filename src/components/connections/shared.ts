// Shape returned by GET /api/v1/connectors.
export type RunStatus = "ok" | "partly" | "failed";
export interface Run { at: string; status: RunStatus; message: string; received: number; created: number; updated: number; rejected: number; problems: Array<{ row: number; errors: string[] }>; trackerRows: number | null }
export interface Connector {
  id: string; name: string; kind: "pull" | "webhook"; url: string; format: "json" | "csv"; rowsPath: string; authHeader: string; hasSecret: boolean; trackerId: string; tracker: string;
  mapping: Array<{ from: string; to: string }>; everyMinutes: number; active: boolean; status: "never run" | RunStatus; failures: number;
  lastAttempt: string | null; lastSuccess: string | null; nextAt: string | null; owner: string; runs: Run[]; quality: number | null;
}

export const statusLabels: Record<Connector["status"], string> = { "never run": "Never run", ok: "Last run succeeded", partly: "Last run partly succeeded", failed: "Last run failed" };
export const statusChip: Record<Connector["status"], string> = { "never run": "chip", ok: "chip chip-good", partly: "chip chip-warn", failed: "chip chip-critical" };
export const hookPath = (id: string) => `/api/v1/hooks/${id}`;
/** A run that stopped before any rows were checked has no counts, so none are shown. */
export const counted = (run: Run | undefined) => Boolean(run && run.trackerRows !== null);
