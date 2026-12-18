"use client";

import { useState } from "react";
import { BellRing, CalendarDays, CheckCircle2, ChevronDown, Loader2, Mail, MonitorSmartphone, Unplug, XCircle } from "lucide-react";
import { useToast } from "@/components/ui/Toast";
import { cn } from "@/lib/utils";
import { useCalendar } from "@/state/calendar";
import { useDemoStore } from "@/state/demo-store";
import { useReminders } from "@/state/reminders";

export function Toggle({ checked, onChange, label, hint, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string; disabled?: boolean }) {
  return (
    <label className={cn("flex items-start justify-between gap-4 py-2", disabled ? "opacity-60" : "cursor-pointer")}>
      <span>
        <span className="block text-sm font-medium text-[var(--ink-1)]">{label}</span>
        {hint ? <span className="block text-xs text-[var(--ink-3)]">{hint}</span> : null}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cn("relative mt-0.5 h-6 w-10 shrink-0 rounded-full transition", checked ? "bg-[var(--accent)]" : "bg-[var(--line-strong)]")}
      >
        <span className={cn("absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all", checked ? "left-[18px]" : "left-0.5")} />
      </button>
    </label>
  );
}

function SetupSteps({ provider }: { provider: "google" | "microsoft" }) {
  const [open, setOpen] = useState(false);
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  return (
    <div className="mt-2">
      <button type="button" className="flex items-center gap-1 text-xs font-medium text-[var(--accent)]" onClick={() => setOpen((v) => !v)}>
        <ChevronDown className={cn("h-3.5 w-3.5 transition", open && "rotate-180")} /> How to get a client ID (one-time, about 5 minutes)
      </button>
      {open ? (
        provider === "google" ? (
          <ol className="mt-2 list-decimal space-y-1 pl-5 text-xs text-[var(--ink-2)]">
            <li>
              Open <a className="text-[var(--accent)] underline" href="https://console.cloud.google.com/apis/library/calendar-json.googleapis.com" target="_blank" rel="noreferrer">Google Cloud Console</a>, create a project, and enable the <b>Google Calendar API</b>.
            </li>
            <li>Under <b>OAuth consent screen</b>, choose External, fill in the app name, and add the people who will test as <b>Test users</b>.</li>
            <li>
              Under <b>Credentials → Create credentials → OAuth client ID</b>, pick <b>Web application</b>, and add this to <b>Authorised JavaScript origins</b>: <code className="rounded bg-[var(--surface-2)] px-1">{origin}</code>
            </li>
            <li>Copy the client ID (ends in <code>.apps.googleusercontent.com</code>) into the box above. To share it with everyone, set <code>NEXT_PUBLIC_GOOGLE_CLIENT_ID</code> in Vercel.</li>
          </ol>
        ) : (
          <ol className="mt-2 list-decimal space-y-1 pl-5 text-xs text-[var(--ink-2)]">
            <li>
              Open <a className="text-[var(--accent)] underline" href="https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade" target="_blank" rel="noreferrer">Microsoft Entra → App registrations</a> and choose <b>New registration</b>.
            </li>
            <li>Supported account types: <b>Accounts in any organisational directory and personal Microsoft accounts</b>.</li>
            <li>
              Redirect URI: platform <b>Single-page application (SPA)</b>, value <code className="rounded bg-[var(--surface-2)] px-1">{origin}/auth-redirect.html</code>
            </li>
            <li>Under <b>API permissions</b>, add Microsoft Graph delegated <b>Calendars.ReadWrite</b> and <b>User.Read</b>.</li>
            <li>Copy the <b>Application (client) ID</b> into the box above. To share it with everyone, set <code>NEXT_PUBLIC_MS_CLIENT_ID</code> in Vercel.</li>
          </ol>
        )
      ) : null}
    </div>
  );
}

export function CalendarSettingsCard() {
  const { settings, updateSettings } = useDemoStore();
  const calendar = useCalendar();
  const { pushToast } = useToast();
  const cal = settings.calendar;
  const name = calendar.provider === "google" ? "Google Calendar" : "Outlook";
  const openPending = calendar.pending.filter((w) => !w.done);

  const connect = async (provider: "google" | "microsoft") => {
    const ok = await calendar.connect(provider);
    if (ok) pushToast(`${provider === "google" ? "Google Calendar" : "Outlook"} connected`);
  };

  return (
    <section id="calendar" className="card card-pad scroll-mt-28">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-1.5 text-sm font-semibold">
            <CalendarDays className="h-4 w-4 text-[var(--accent)]" /> Calendar
          </h3>
          <p className="mt-0.5 max-w-xl text-xs text-[var(--ink-3)]">
            Each action becomes an all-day event on its due date, with a reminder at 09:00 the day before. The owner is invited by email, so it lands in their calendar too. Completing an action marks the event ✓ and stops its reminders.
          </p>
        </div>
        <span className={cn("chip", calendar.status === "connected" ? "chip-good" : calendar.status === "reconnect" ? "chip-warn" : "")}>
          {calendar.status === "connected" ? `Connected · ${calendar.account}` : calendar.status === "reconnect" ? "Session expired" : "Not connected"}
        </span>
      </div>

      {calendar.provider ? (
        <div className="mt-4 space-y-3">
          <div className="flex flex-wrap items-center gap-2 rounded-xl bg-[var(--surface-2)] p-3">
            <p className="flex-1 text-sm">
              <b>{name}</b> · {calendar.account}
              <span className="block text-xs text-[var(--ink-3)]">
                {openPending.length ? `${openPending.length} open ${openPending.length === 1 ? "item is" : "items are"} not in the calendar yet` : "All open items are in the calendar"}
              </span>
            </p>
            {calendar.status === "reconnect" ? (
              <button className="btn btn-sm" onClick={() => void connect(calendar.provider!)} disabled={calendar.busy}>
                Reconnect
              </button>
            ) : null}
            <button
              className="btn btn-primary btn-sm"
              disabled={!openPending.length || calendar.busy}
              onClick={async () => {
                const r = await calendar.syncItems(openPending);
                pushToast(r.failed ? `${r.ok} synced, ${r.failed} failed` : `${r.ok} items added to ${name}`, { tone: r.failed ? "error" : "success" });
              }}
            >
              {calendar.busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null} Sync {openPending.length} now
            </button>
            <button className="btn btn-ghost btn-sm" onClick={calendar.disconnect}>
              <Unplug className="h-3.5 w-3.5" /> Disconnect
            </button>
          </div>
          <div className="divide-y divide-[var(--line)]">
            <Toggle
              checked={cal.autoSync}
              onChange={(v) => updateSettings({ calendar: { ...cal, autoSync: v } })}
              label="Sync automatically"
              hint="New actions, and changes to synced ones (date, owner, completion), go to the calendar without a click"
            />
            <Toggle
              checked={cal.inviteOwners}
              onChange={(v) => updateSettings({ calendar: { ...cal, inviteOwners: v } })}
              label="Invite the owner"
              hint="Adds the owner as an attendee using their email from People below"
            />
          </div>
          {calendar.provider === "google" ? (
            <p className="text-[11px] text-[var(--ink-3)]">Google sign-in lasts an hour for browser apps. When it expires, Titan asks you to reconnect before the next sync.</p>
          ) : null}
        </div>
      ) : (
        <div className="mt-4 grid gap-3 md:grid-cols-2">
          {(
            [
              { id: "google", title: "Google Calendar", sub: "Gmail and Google Workspace", key: "googleClientId", value: calendar.googleClientId, placeholder: "xxxx.apps.googleusercontent.com" },
              { id: "microsoft", title: "Outlook / Microsoft 365", sub: "Work, school or Outlook.com", key: "microsoftClientId", value: calendar.microsoftClientId, placeholder: "00000000-0000-0000-0000-000000000000" },
            ] as const
          ).map((p) => (
            <div key={p.id} className="rounded-xl border border-[var(--line)] p-3">
              <p className="text-sm font-semibold">{p.title}</p>
              <p className="text-xs text-[var(--ink-3)]">{p.sub}</p>
              <label className="mt-3 block">
                <span className="mb-1 block text-xs font-medium text-[var(--ink-2)]">Client ID</span>
                <input
                  className="input font-mono text-xs"
                  placeholder={p.placeholder}
                  value={cal[p.key] || p.value}
                  onChange={(e) => updateSettings({ calendar: { ...cal, [p.key]: e.target.value } })}
                />
              </label>
              <button className="btn btn-primary btn-sm mt-3" disabled={!p.value || calendar.busy} onClick={() => void connect(p.id)}>
                {calendar.busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null} Connect {p.title.split(" /")[0]}
              </button>
              <SetupSteps provider={p.id} />
            </div>
          ))}
        </div>
      )}

      {calendar.lastError ? (
        <p className="mt-3 flex items-center gap-1.5 text-xs text-[var(--critical-ink)]">
          <XCircle className="h-4 w-4" /> {calendar.lastError}
        </p>
      ) : null}
      <p className="mt-3 text-[11px] text-[var(--ink-3)]">
        No setup? Every action already has a calendar button: add to Google or Outlook from a pre-filled link, or download an .ics file for any calendar app.
      </p>
    </section>
  );
}

export function NotificationSettingsCard() {
  const { settings, updateSettings } = useDemoStore();
  const reminders = useReminders();
  const { pushToast } = useToast();
  const prefs = settings.notifications;
  const [sending, setSending] = useState(false);
  const set = (patch: Partial<typeof prefs>) => updateSettings({ notifications: { ...prefs, ...patch } });

  const enableDesktop = async (on: boolean) => {
    if (!on) return set({ browser: false });
    const granted = await reminders.enableBrowser();
    if (granted) {
      set({ browser: true });
      new Notification("Titan Brief reminders are on", { body: `You'll be alerted about overdue items and anything due within ${prefs.dueSoonDays} days.` });
    } else {
      pushToast(reminders.permission === "unsupported" ? "This browser doesn't support notifications" : "Notifications are blocked. Allow them in the browser's site settings (padlock icon).", { tone: "error" });
    }
  };

  return (
    <section id="notifications" className="card card-pad scroll-mt-28">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-1.5 text-sm font-semibold">
            <BellRing className="h-4 w-4 text-[var(--accent)]" /> Reminders & notifications
          </h3>
          <p className="mt-0.5 max-w-xl text-xs text-[var(--ink-3)]">
            Titan watches every action and task. Anything overdue and still open, or due within your window, shows in the bell and can alert you and its owner.
          </p>
        </div>
        <span className={cn("chip", reminders.overdue.length ? "chip-critical" : "chip-good")}>
          {reminders.overdue.length} overdue · {reminders.dueSoon.length} due soon
        </span>
      </div>

      <div className="mt-3 divide-y divide-[var(--line)]">
        <label className="flex items-center justify-between gap-4 py-2">
          <span>
            <span className="block text-sm font-medium text-[var(--ink-1)]">&quot;Due soon&quot; means within</span>
            <span className="block text-xs text-[var(--ink-3)]">Applies to the bell, the Command Centre and all reminders</span>
          </span>
          <select className="input w-auto" value={prefs.dueSoonDays} onChange={(e) => set({ dueSoonDays: Number(e.target.value) })} aria-label="Due soon window">
            {[1, 2, 3, 5, 7].map((d) => (
              <option key={d} value={d}>
                {d} {d === 1 ? "day" : "days"}
              </option>
            ))}
          </select>
        </label>

        <div>
          <Toggle
            checked={prefs.browser && reminders.permission === "granted"}
            onChange={(v) => void enableDesktop(v)}
            label="Desktop alerts"
            hint={
              reminders.permission === "denied"
                ? "Blocked by the browser. Allow notifications for this site, then switch on."
                : "Pops up on this computer while Titan is open in a tab: once per item per day, checked every 15 minutes"
            }
          />
        </div>

        <div>
          <Toggle
            checked={prefs.email && !!reminders.emailConfigured}
            disabled={!reminders.emailConfigured}
            onChange={(v) => set({ email: v })}
            label="Daily email digest to owners"
            hint={
              reminders.emailConfigured
                ? `Each owner with an email gets one email a day listing their overdue and due-soon items${reminders.lastDigest ? ` · last sent ${reminders.lastDigest}` : ""}`
                : "Needs RESEND_API_KEY on the server (free at resend.com). Until then, the Remind buttons open a pre-written email in your mail app."
            }
          />
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          className="btn btn-sm"
          disabled={sending || reminders.count === 0}
          onClick={async () => {
            setSending(true);
            const r = await reminders.sendDigest();
            setSending(false);
            if (r.viaMailApp) return;
            pushToast(
              r.error ? `Reminders: ${r.error}` : `Sent to ${r.sent} ${r.sent === 1 ? "person" : "people"}${r.missingEmail.length ? `; no email for ${r.missingEmail.join(", ")}` : ""}`,
              { tone: r.error || r.missingEmail.length ? "error" : "success" },
            );
          }}
        >
          {sending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Mail className="h-3.5 w-3.5" />} Send reminders now
        </button>
        {prefs.browser && reminders.permission === "granted" ? (
          <button
            className="btn btn-ghost btn-sm"
            onClick={() => new Notification("Test from Titan Brief", { body: `${reminders.overdue.length} overdue, ${reminders.dueSoon.length} due soon.` })}
          >
            <MonitorSmartphone className="h-3.5 w-3.5" /> Test desktop alert
          </button>
        ) : null}
        <span className="flex items-center gap-1 text-xs text-[var(--ink-3)]">
          {reminders.emailConfigured ? <CheckCircle2 className="h-3.5 w-3.5 text-[var(--good-ink)]" /> : null}
          {reminders.emailConfigured ? "Server email ready" : ""}
        </span>
      </div>
      <p className="mt-3 text-[11px] text-[var(--ink-3)]">
        For reminders when Titan is closed, connect a calendar: synced items carry their own calendar reminders on every device.
      </p>
    </section>
  );
}
