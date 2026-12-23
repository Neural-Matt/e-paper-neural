// Shapes returned by GET /api/v1/documents.
export interface DocumentSummary {
  id: string; title: string; kind: string; classification: string; audience: string; unit: string | null; owner: string; liveVersion: number | null; reviewOn: string | null; expiresOn: string | null;
  archivedAt: string | null; mustAcknowledge: boolean; mine: boolean; draftStatus: VersionStatus | null; toApprove: boolean; toConfirm: boolean;
}
export type VersionStatus = "draft" | "submitted" | "approved" | "returned";
export interface Related { label: string; link: string }
export interface DocumentDetail {
  document: {
    id: string; title: string; kind: string; classification: "internal" | "restricted" | "confidential"; audience: "everyone" | "unit" | "people"; unit_id: string | null; people: string[];
    owner_id: string; approver_id: string | null; must_acknowledge: boolean; review_on: string | null; expires_on: string | null; retain_until: string | null; related: Related[];
    live_version: number | null; archived_at: string | null; reads: boolean | null;
  };
  body: string; version: number | null;
  versions: Array<{ version: number; note: string; status: VersionStatus; createdAt: string; author: string; decidedBy: string | null; decidedAt: string | null; decisionNote: string | null }>;
  confirmed: string | null; readers: Array<{ name: string; confirmed: boolean }> | null; can: { edit: boolean; approve: boolean };
}
/** Kept in step with the server's list of document kinds. */
export const documentKinds = ["Policy", "SOP", "Contract", "Training", "Meeting minutes", "Report", "Strategic plan", "Template", "Process", "FAQ", "Announcement", "Decision", "Lessons learned"];
export const versionLabels: Record<VersionStatus, string> = { draft: "Draft", submitted: "Waiting for approval", approved: "Approved", returned: "Sent back for changes" };
export const documentLink = (id: string) => `/knowledge?id=${encodeURIComponent(id)}`;
