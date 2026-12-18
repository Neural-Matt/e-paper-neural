import { localDate } from "@/lib/date";
import { WorkItem } from "@/lib/reminders";

/**
 * Calendar events for work items: all-day on the due date, with a reminder at 09:00 the day before.
 * Pure helpers only; the OAuth clients live in src/state/calendar.tsx.
 */

/** Minutes before an all-day event's start (midnight) for a 09:00 reminder the previous day. */
export const REMINDER_MINUTES = 15 * 60;

export interface CalendarEventDraft {
  title: string;
  description: string;
  date: string; // YYYY-MM-DD
  endDate: string; // exclusive, YYYY-MM-DD
  attendee?: { name: string; email: string };
  done: boolean;
}

function nextDay(date: string): string {
  const d = new Date(`${date}T00:00:00`);
  d.setDate(d.getDate() + 1);
  return localDate(d);
}

export function eventDraft(item: WorkItem, ownerEmail: string | undefined, appUrl: string): CalendarEventDraft {
  const lines = [
    `${item.collection === "actions" ? "Action" : "Task"} owner: ${item.owner}`,
    `Priority: ${item.priority} · Status: ${item.status}`,
    item.detail ? `\n${item.detail}` : "",
    `\nOpen in Titan Brief: ${appUrl}/action-centre?search=${encodeURIComponent(item.title)}`,
  ];
  return {
    title: `${item.done ? "✓ " : ""}${item.title}`,
    description: lines.filter(Boolean).join("\n"),
    date: item.dueDate,
    endDate: nextDay(item.dueDate),
    attendee: ownerEmail ? { name: item.owner, email: ownerEmail } : undefined,
    done: item.done,
  };
}

/** Fingerprint of the fields we push, so only real changes trigger a re-sync. */
export function eventHash(item: WorkItem, ownerEmail: string | undefined): string {
  return [item.title, item.dueDate, item.done ? "done" : "open", item.owner, ownerEmail ?? "", item.priority].join("|");
}

const compact = (date: string) => date.replace(/-/g, "");

function icsEscape(text: string) {
  return text.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

/** RFC 5545 calendar file; imports into Google, Outlook, Apple Calendar and others. */
export function toIcs(items: Array<{ uid: string; draft: CalendarEventDraft }>, calendarName = "Titan Brief"): string {
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Titan Brief//Actions//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", `X-WR-CALNAME:${icsEscape(calendarName)}`];
  for (const { uid, draft } of items) {
    lines.push(
      "BEGIN:VEVENT",
      `UID:${uid}@titan-brief`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${compact(draft.date)}`,
      `DTEND;VALUE=DATE:${compact(draft.endDate)}`,
      `SUMMARY:${icsEscape(draft.title)}`,
      `DESCRIPTION:${icsEscape(draft.description)}`,
      "TRANSP:TRANSPARENT",
    );
    if (draft.attendee) lines.push(`ATTENDEE;CN=${icsEscape(draft.attendee.name)};ROLE=REQ-PARTICIPANT:mailto:${draft.attendee.email}`);
    if (!draft.done) {
      lines.push("BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${icsEscape(draft.title)}`, `TRIGGER:-PT${REMINDER_MINUTES}M`, "END:VALARM");
    }
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.join("\r\n");
}

/** Opens Google Calendar's "new event" screen pre-filled. No sign-in or setup needed. */
export function googleTemplateUrl(draft: CalendarEventDraft): string {
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: draft.title,
    dates: `${compact(draft.date)}/${compact(draft.endDate)}`,
    details: draft.description,
  });
  if (draft.attendee) params.set("add", draft.attendee.email);
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

/** Opens Outlook on the web's "new event" screen pre-filled. No sign-in or setup needed. */
export function outlookComposeUrl(draft: CalendarEventDraft): string {
  const params = new URLSearchParams({
    path: "/calendar/action/compose",
    rru: "addevent",
    subject: draft.title,
    body: draft.description,
    startdt: draft.date,
    enddt: draft.endDate,
    allday: "true",
  });
  if (draft.attendee) params.set("to", draft.attendee.email);
  return `https://outlook.office.com/calendar/0/deeplink/compose?${params.toString()}`;
}

// ---------- Provider payloads ----------

export function googleEventBody(draft: CalendarEventDraft) {
  return {
    summary: draft.title,
    description: draft.description,
    start: { date: draft.date },
    end: { date: draft.endDate },
    transparency: "transparent",
    attendees: draft.attendee ? [{ email: draft.attendee.email, displayName: draft.attendee.name }] : [],
    reminders: draft.done
      ? { useDefault: false, overrides: [] }
      : {
          useDefault: false,
          overrides: [
            { method: "popup", minutes: REMINDER_MINUTES },
            { method: "email", minutes: REMINDER_MINUTES },
          ],
        },
  };
}

export function microsoftEventBody(draft: CalendarEventDraft, timeZone: string) {
  return {
    subject: draft.title,
    body: { contentType: "text", content: draft.description },
    start: { dateTime: `${draft.date}T00:00:00`, timeZone },
    end: { dateTime: `${draft.endDate}T00:00:00`, timeZone },
    isAllDay: true,
    showAs: "free",
    isReminderOn: !draft.done,
    reminderMinutesBeforeStart: REMINDER_MINUTES,
    attendees: draft.attendee ? [{ emailAddress: { address: draft.attendee.email, name: draft.attendee.name }, type: "required" }] : [],
  };
}
