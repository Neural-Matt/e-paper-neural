import { dateIn, timeIn } from "@/server/policy";

// Shapes returned by GET /api/v1/meetings.
export interface MeetingSummary {
  id: string; ref: string; title: string; kind: string; startsAt: string; minutes: number; place: string; repeat: Repeat | null; status: "scheduled" | "held" | "cancelled";
  minutesStatus: MinutesStatus; organiser: string; attendance: string | null; people: number; toApprove: boolean;
}
export type Repeat = "daily" | "weekly" | "monthly" | "quarterly";
export type MinutesStatus = "draft" | "submitted" | "approved";
export interface AgendaItem { id: string; title: string; notes: string; link: string }
export interface Meeting {
  id: string; ref: string; title: string; kind: string; starts_at: string; minutes: number; place: string; repeat: Repeat | null; organiser_id: string; approver_id: string | null;
  status: MeetingSummary["status"]; agenda: AgendaItem[]; notes: string; transcript: string; minutes_status: MinutesStatus; version: number;
}
export interface Person { id: string; name: string; attendance: string; transcriptConsent: boolean }
export interface Outcome {
  id: string; kind: "action" | "decision"; text: string; recordId: string | null; ownerId: string | null; owner: string | null;
  status: "agreed" | "implemented" | "verified" | "dropped"; outcome: string | null; verifiedBy: string | null; ref: string | null; state: string | null;
}
export interface Earlier { id: string; kind: "action" | "decision"; text: string; ref: string | null; recordId: string | null; state: string | null; status: string; owner: string | null; due: string | null }
export interface MeetingDetail { meeting: Meeting; people: Person[]; outcomes: Outcome[]; previous: Earlier[]; can: { organise: boolean; approve: boolean } }

export const kinds = ["executive", "departmental", "board", "project", "client", "other"] as const;
export const attendanceLabels: Record<string, string> = { invited: "Not answered", accepted: "Coming", declined: "Not coming", present: "Attended", apologies: "Sent apologies", absent: "Absent" };
export const minutesLabels: Record<MinutesStatus, string> = { draft: "Minutes not yet approved", submitted: "Minutes waiting for approval", approved: "Minutes approved" };
export const newItemId = () => `a${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

export const whenIn = (iso: string, zone: string) =>
  `${new Date(iso).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: zone })}, ${timeIn(zone, new Date(iso))}`;
export const dayIn = (iso: string, zone: string) => dateIn(zone, new Date(iso));

/** A calendar file for one meeting. Each meeting in a repeating series has its own. */
export function downloadIcs(m: Meeting, zone: string) {
  const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const text = (v: string) => v.replace(/\\/g, "\\\\").replace(/\r?\n/g, "\\n").replace(/([,;])/g, "\\$1");
  const start = new Date(m.starts_at);
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Titan Brief//Meetings//EN", "BEGIN:VEVENT", `UID:${m.id}@titan-brief`, `DTSTAMP:${stamp(new Date())}`,
    `DTSTART:${stamp(start)}`, `DTEND:${stamp(new Date(start.getTime() + m.minutes * 60_000))}`, `SUMMARY:${text(m.title)}`,
    ...(m.place ? [`LOCATION:${text(m.place)}`] : []),
    `DESCRIPTION:${text([`${m.ref} (${zone})`, ...m.agenda.map((a, i) => `${i + 1}. ${a.title}`)].join("\n"))}`,
    ...(m.status === "cancelled" ? ["STATUS:CANCELLED"] : []),
    "END:VEVENT", "END:VCALENDAR",
  ];
  // Calendar files limit line length; longer lines continue after a space.
  const folded = lines.map((line) => line.match(/.{1,60}/gu)?.join("\r\n ") ?? line).join("\r\n");
  const url = URL.createObjectURL(new Blob([`${folded}\r\n`], { type: "text/calendar;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `${m.ref}.ics`;
  a.click();
  URL.revokeObjectURL(url);
}
