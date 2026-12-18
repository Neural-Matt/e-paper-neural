"use client";

import Link from "next/link";
import { CalendarCheck2, CalendarPlus, Download, ExternalLink, Link2, Loader2, RefreshCw } from "lucide-react";
import { Menu, MenuDivider, MenuItem } from "@/components/ui/Menu";
import { useToast } from "@/components/ui/Toast";
import { downloadText } from "@/lib/csv";
import { eventDraft, googleTemplateUrl, outlookComposeUrl, toIcs } from "@/lib/calendar";
import { WorkItem } from "@/lib/reminders";
import { cn } from "@/lib/utils";
import { useCalendar } from "@/state/calendar";
import { useReminders } from "@/state/reminders";

const providerName = { google: "Google Calendar", microsoft: "Outlook" } as const;

function slug(text: string) {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "item";
}

/** Per-item calendar menu: sync to the connected calendar, or add via Google/Outlook link or .ics with no setup. */
export function CalendarButton({ item, compact = true }: { item: WorkItem; compact?: boolean }) {
  const calendar = useCalendar();
  const { ownerEmail } = useReminders();
  const { pushToast } = useToast();
  const email = ownerEmail(item.owner);
  const draft = eventDraft(item, email, typeof window === "undefined" ? "" : window.location.origin);
  const synced = calendar.provider ? calendar.isSynced(item) : false;

  const sync = async () => {
    const result = await calendar.syncItems([item]);
    if (result.ok) pushToast(`Added to ${providerName[calendar.provider!]}${email ? `, invite sent to ${item.owner}` : ""}`);
    else pushToast(calendar.lastError ?? "Calendar sync failed", { tone: "error" });
  };

  return (
    <Menu
      width="w-72"
      trigger={({ toggle }) => (
        <button
          type="button"
          onClick={toggle}
          aria-label={`Add ${item.title} to calendar`}
          title={synced ? "In calendar" : "Add to calendar"}
          className={cn("btn btn-ghost btn-sm", compact && "px-2", synced && "text-[var(--good-ink)]")}
        >
          {synced ? <CalendarCheck2 className="h-3.5 w-3.5" /> : <CalendarPlus className="h-3.5 w-3.5" />}
          {compact ? null : synced ? "In calendar" : "Calendar"}
        </button>
      )}
    >
      {(close) => (
        <>
          <p className="px-3 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--ink-3)]">Add to calendar</p>
          {calendar.provider ? (
            <MenuItem
              icon={calendar.busy ? <Loader2 className="h-4 w-4 animate-spin" /> : synced ? <RefreshCw className="h-4 w-4" /> : <CalendarCheck2 className="h-4 w-4" />}
              hint={
                calendar.status === "reconnect"
                  ? "Session expired. You'll be asked to sign in again"
                  : email
                    ? `Invites ${item.owner} with a reminder the day before`
                    : `No email for ${item.owner}: add it in Settings to invite them`
              }
              onClick={() => {
                close();
                void sync();
              }}
              disabled={calendar.busy}
            >
              {synced ? "Update in" : "Send to"} {providerName[calendar.provider]}
            </MenuItem>
          ) : null}
          <MenuItem icon={<ExternalLink className="h-4 w-4" />} href={googleTemplateUrl(draft)} onClick={close} hint="Opens a pre-filled event">
            Google Calendar
          </MenuItem>
          <MenuItem icon={<ExternalLink className="h-4 w-4" />} href={outlookComposeUrl(draft)} onClick={close} hint="Outlook on the web / Microsoft 365">
            Outlook
          </MenuItem>
          <MenuItem
            icon={<Download className="h-4 w-4" />}
            hint="Apple Calendar, Outlook desktop, anything"
            onClick={() => {
              close();
              downloadText(`${slug(item.title)}.ics`, toIcs([{ uid: item.key, draft }]), "text/calendar");
            }}
          >
            Download .ics
          </MenuItem>
          {!calendar.provider ? (
            <>
              <MenuDivider />
              <Link href="/settings#calendar" onClick={close} className="flex items-center gap-2.5 px-3 py-2 text-sm font-medium text-[var(--accent)] hover:bg-[var(--surface-2)]">
                <Link2 className="h-4 w-4" /> Connect a calendar for one-click sync
              </Link>
            </>
          ) : null}
        </>
      )}
    </Menu>
  );
}
