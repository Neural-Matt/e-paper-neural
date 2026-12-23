"use client";

import { useCallback, useEffect, useState } from "react";
import type { State } from "@/server/commitments";
import { api, WorkspacePayload } from "@/state/shared-sync";

// Shapes returned by GET /api/v1/commitments and /history.
export interface ChecklistItem { id: string; text: string; done: boolean }
export interface Evidence { label: string; url: string }
export interface Commitment {
  id: string;
  version: number;
  data: {
    title?: string; description?: string; outcome?: string; criteria?: string; priority?: string; dueDate?: string; dueTime?: string; owner?: string;
    progress?: number; estimate?: number | null; actual?: number | null; comment?: string; checklist?: ChecklistItem[]; evidence?: Evidence[];
  };
  ownerId: string | null;
  department: string | null;
  ref: string;
  state: State;
  assignedBy: string | null;
  originalDue: string | null;
  dueChanges: number;
  evidenceRequired: boolean;
  approverId: string | null;
  escalateTo: string | null;
  contributors: string[];
  dependsOn: string[];
  recurrence: string | null;
  completedAt: string | null;
  verifiedAt: string | null;
  overdue: boolean | null;
  manages: boolean;
}
export interface HistoryEvent { id: string; kind: string; actor: string | null; detail: Record<string, unknown>; at: string }

export const stateLabels: Record<State, string> = {
  draft: "Not assigned", assigned: "Not yet agreed", awaiting_acknowledgement: "Waiting to be accepted", accepted: "Accepted", not_started: "Not started",
  in_progress: "In progress", on_track: "On track", at_risk: "At risk", blocked: "Blocked", pending_review: "Waiting for review", pending_approval: "Waiting for approval",
  completed: "Done", verified_closed: "Verified and closed", reopened: "Reopened", cancelled: "Cancelled", deferred: "Deferred",
};
export const stateChip = (state: State) =>
  state === "blocked" ? "chip chip-critical" : state === "at_risk" || state === "reopened" ? "chip chip-warn" : state === "completed" || state === "verified_closed" || state === "on_track" ? "chip chip-good" : "chip";

export const isFinished = (c: Commitment) => c.state === "completed" || c.state === "verified_closed" || c.state === "cancelled";
export const isSubmitted = (c: Commitment) => c.state === "pending_review" || c.state === "pending_approval";

export const commitmentLink = (id: string) => `/commitments?id=${encodeURIComponent(id)}`;

/** Waiting for this person to check it: named approver, or the person who assigned it. */
export const awaitsReviewBy = (c: Commitment, me: string) =>
  (c.state === "pending_approval" && c.approverId === me) || (c.state === "pending_review" && c.assignedBy === me && c.ownerId !== me);

export function formatDay(value?: string | null) {
  if (!value) return "No date";
  const date = new Date(`${value.slice(0, 10)}T12:00:00`);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}
export const formatWhen = (value: string) => new Date(value).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

/** Which steps to offer this person. The server still decides. */
export function rightsFor(c: Commitment, shared: WorkspacePayload) {
  const me = shared.member.id;
  const owner = c.ownerId === me;
  const self = owner && (!c.assignedBy || c.assignedBy === me);
  const boss = c.manages;
  const open = !isFinished(c) && !isSubmitted(c);
  const reviewer = c.state === "pending_approval" ? c.approverId === me : boss;
  return {
    owner,
    boss,
    accept: owner && ["awaiting_acknowledgement", "assigned", "reopened"].includes(c.state),
    decline: owner && !self && ["awaiting_acknowledgement", "assigned"].includes(c.state),
    progress: open && (owner || boss || c.contributors.includes(me)),
    submit: open && (owner || boss),
    verify: (isSubmitted(c) || c.state === "completed") && (!owner || self) && reviewer,
    sendBack: isSubmitted(c) && !owner && reviewer,
    reopen: isFinished(c) && (boss || (owner && c.state === "completed")),
    cancel: boss && !isFinished(c),
    defer: boss && !isFinished(c),
    deadline: (boss || owner) && !isFinished(c),
    reassign: boss && !isFinished(c),
    edit: (owner || boss) && c.state !== "verified_closed",
  };
}

/** Loads one GET endpoint and reloads on demand. Old data stays on screen if a reload fails. */
export function useLoad<T>(path: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(
    () =>
      api<T>(path).then(
        (next) => {
          setData(next);
          setError(null);
        },
        (caught: Error) => setError(caught.message),
      ),
    [path],
  );
  useEffect(() => {
    void reload();
  }, [reload]);
  return { data, error, reload };
}
