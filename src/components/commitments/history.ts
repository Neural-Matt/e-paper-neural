import type { State } from "@/server/commitments";
import { formatDay, HistoryEvent, stateLabels } from "./shared";

const fieldNames: Record<string, string> = {
  title: "title", description: "description", outcome: "expected outcome", criteria: "acceptance criteria", priority: "priority", dueTime: "due time", startDate: "start date",
  estimate: "estimate", actual: "actual effort", checklist: "checklist", evidence: "evidence", evidenceRequired: "whether evidence is required", approverId: "approver",
  escalateTo: "escalation contact", contributors: "contributors", dependsOn: "dependencies", recurrence: "repeat",
};

/** One history entry in plain words. Reasons and notes are returned separately so they can be quoted. */
export function describeEvent(event: HistoryEvent, name: (id: string) => string): { text: string; note?: string } {
  const d = event.detail ?? {};
  const s = (key: string) => (typeof d[key] === "string" ? (d[key] as string) : "");
  const state = (key: string) => stateLabels[s(key) as State] ?? s(key);
  const who = event.actor ?? "Titan";
  const moved = `from ${formatDay(s("from"))} to ${formatDay(s("to"))}`;
  switch (event.kind) {
    case "created":
      return { text: s("from") ? `Titan created this as a repeat of ${s("from")}.` : `${who} created this${s("owner") ? ` for ${s("owner")}` : ""}.` };
    case "accepted": return { text: `${who} accepted it.` };
    case "declined": return { text: `${who} declined it.`, note: s("reason") };
    case "progress":
      return { text: `${who} updated progress: ${state("to")}${typeof d.progress === "number" ? `, ${d.progress}%` : ""}.`, note: s("note") };
    case "submitted": return { text: `${who} handed it in. Now: ${state("to")}.`, note: s("note") };
    case "verified": return { text: `${who} verified and closed it.`, note: s("note") };
    case "returned": return { text: `${who} sent it back.`, note: s("reason") };
    case "reopened": return { text: `${who} reopened it.`, note: s("reason") };
    case "cancelled": return { text: `${who} cancelled it.`, note: s("reason") };
    case "defer": return { text: `${who} deferred it, moving the deadline ${moved}.`, note: s("reason") };
    case "deadline": return { text: `${who} moved the deadline ${moved}.`, note: s("reason") };
    case "deadline_requested": return { text: `${who} asked to move the deadline ${moved}.`, note: s("reason") };
    case "reassigned": return { text: `${who} reassigned it from ${s("from") || "nobody"} to ${s("to") || "nobody"}.`, note: s("reason") };
    case "state": return { text: `${who} changed it from ${state("from")} to ${state("to")}.` };
    case "edited": {
      const fields = Array.isArray(d.fields) ? d.fields.map((f) => fieldNames[String(f)] ?? String(f)) : [];
      return { text: `${who} changed the ${fields.join(", ") || "details"}.` };
    }
    case "escalated": {
      const days = /^overdue_(\d+)$/.exec(s("stage"))?.[1];
      const why = days ? `${days} ${days === "1" ? "day" : "days"} overdue` : s("stage") === "critical_missed" ? "critical deadline missed" : "deadline reminder";
      return { text: `Titan escalated this to ${name(s("to"))} (${why}).` };
    }
    default: return { text: `${who}: ${event.kind.replaceAll("_", " ")}.` };
  }
}
