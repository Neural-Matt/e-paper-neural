"use client";

import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { localDate } from "@/lib/date";
import { computeReminders, dueLabel, emailFor, groupByOwner, ReminderSummary, WorkItem } from "@/lib/reminders";
import { useDemoStore } from "@/state/demo-store";

/**
 * Reminders for commitments that are due soon or overdue:
 * - desktop notifications while Titan is open (once per item per day)
 * - a daily email digest to every owner with an email address (server needs RESEND_API_KEY)
 * - one-click nudges, falling back to the user's mail app when server email is not configured
 */

type Permission = NotificationPermission | "unsupported";

interface RemindersApi extends ReminderSummary {
  count: number;
  permission: Permission;
  emailConfigured: boolean | null;
  enableBrowser: () => Promise<boolean>;
  sendDigest: (owners?: string[]) => Promise<{ sent: number; missingEmail: string[]; viaMailApp: boolean; error?: string }>;
  nudge: (item: WorkItem) => Promise<"sent" | "mail-app" | "no-email">;
  ownerEmail: (name: string) => string | undefined;
  lastDigest: string | null;
}

const RemindersContext = createContext<RemindersApi | null>(null);

const NOTIFIED_KEY = "titan-notified-v1";
const DIGEST_KEY = "titan-digest-day-v1";

function readNotified(): Record<string, string> {
  try {
    return JSON.parse(window.localStorage.getItem(NOTIFIED_KEY) || "{}") as Record<string, string>;
  } catch {
    return {};
  }
}

function currentPermission(): Permission {
  return typeof window !== "undefined" && "Notification" in window ? Notification.permission : "unsupported";
}

function mailtoFor(email: string, name: string, items: WorkItem[], organisation: string, appUrl: string) {
  const first = name.split(" ")[0];
  const subject = `Reminder: ${items.length === 1 ? items[0].title : `${items.length} items to close`}`;
  const body = [
    `Hi ${first},`,
    "",
    "A quick reminder on the following:",
    ...items.map((i) => `• ${i.title} (${dueLabel(i.daysLeft)})`),
    "",
    `Please update the status in Titan Brief: ${appUrl}/action-centre`,
    "",
    `Thanks`,
  ].join("\n");
  return `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(`[${organisation}] ${subject}`)}&body=${encodeURIComponent(body)}`;
}

export function RemindersProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const { data, settings } = useDemoStore();
  const prefs = settings.notifications;
  const summary = useMemo(() => computeReminders(data, prefs.dueSoonDays), [data, prefs.dueSoonDays]);
  const [permission, setPermission] = useState<Permission>(currentPermission);
  const [emailConfigured, setEmailConfigured] = useState<boolean | null>(null);
  const [lastDigest, setLastDigest] = useState<string | null>(() => (typeof window === "undefined" ? null : window.localStorage.getItem(DIGEST_KEY)));
  const appUrl = typeof window === "undefined" ? "" : window.location.origin;

  const ownerEmail = useCallback((name: string) => emailFor(data, name, settings.userName, settings.userEmail), [data, settings.userName, settings.userEmail]);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/notify")
      .then((r) => r.json())
      .then((j: { emailConfigured?: boolean }) => !cancelled && setEmailConfigured(Boolean(j.emailConfigured)))
      .catch(() => !cancelled && setEmailConfigured(false));
    return () => {
      cancelled = true;
    };
  }, []);

  const enableBrowser = useCallback(async () => {
    if (!("Notification" in window)) {
      setPermission("unsupported");
      return false;
    }
    const result = Notification.permission === "default" ? await Notification.requestPermission() : Notification.permission;
    setPermission(result);
    return result === "granted";
  }, []);

  // Desktop notifications: on load, whenever reminders change, and every 15 minutes.
  useEffect(() => {
    if (!prefs.browser || permission !== "granted") return;
    const run = () => {
      const today = localDate();
      const notified = readNotified();
      const fresh = [...summary.overdue, ...summary.dueSoon].filter((item) => notified[item.key] !== today);
      if (!fresh.length) return;
      const open = () => {
        window.focus();
        router.push("/action-centre?status=Stuck");
      };
      if (fresh.length > 3) {
        const overdue = fresh.filter((i) => i.daysLeft < 0).length;
        const n = new Notification("Titan Brief: commitments need closing", {
          body: `${overdue} overdue, ${fresh.length - overdue} due soon. Top: ${fresh[0].title} (${fresh[0].owner}, ${dueLabel(fresh[0].daysLeft)})`,
          tag: "titan-digest",
        });
        n.onclick = open;
      } else {
        for (const item of fresh) {
          const n = new Notification(item.daysLeft < 0 ? `Overdue: ${item.title}` : `Due ${item.daysLeft === 0 ? "today" : "soon"}: ${item.title}`, {
            body: `${item.owner} · ${dueLabel(item.daysLeft)} · ${item.priority} priority`,
            tag: item.key,
          });
          n.onclick = open;
        }
      }
      for (const item of fresh) notified[item.key] = today;
      window.localStorage.setItem(NOTIFIED_KEY, JSON.stringify(notified));
    };
    run();
    const timer = window.setInterval(run, 15 * 60 * 1000);
    return () => window.clearInterval(timer);
  }, [prefs.browser, permission, summary, router]);

  const sendDigest = useCallback(
    async (owners?: string[]) => {
      const due = [...summary.overdue, ...summary.dueSoon].filter((i) => !owners || owners.includes(i.owner));
      const groups = groupByOwner(due);
      const missingEmail: string[] = [];
      const recipients: Array<{ email: string; name: string; items: Array<{ title: string; due: string; priority: string; overdue: boolean }> }> = [];
      for (const [name, items] of groups) {
        const email = ownerEmail(name);
        if (!email) {
          missingEmail.push(name);
          continue;
        }
        recipients.push({ email, name, items: items.map((i) => ({ title: i.title, due: dueLabel(i.daysLeft), priority: i.priority, overdue: i.daysLeft < 0 })) });
      }
      if (!recipients.length) return { sent: 0, missingEmail, viaMailApp: false };

      if (!emailConfigured) {
        // No server email: open one pre-written email in the user's mail app (first owner), the rest can follow.
        const first = recipients[0];
        window.location.href = mailtoFor(first.email, first.name, groups.get(first.name) ?? [], data.organisationName, appUrl);
        return { sent: 0, missingEmail, viaMailApp: true };
      }

      try {
        const response = await fetch("/api/notify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ organisation: data.organisationName, appUrl, recipients }),
        });
        const json = (await response.json()) as { sent?: number; failed?: Array<{ email: string; error: string }>; error?: string };
        const today = localDate();
        window.localStorage.setItem(DIGEST_KEY, today);
        setLastDigest(today);
        return { sent: json.sent ?? 0, missingEmail, viaMailApp: false, error: json.error ?? (json.failed?.length ? `${json.failed.length} failed: ${json.failed[0].error}` : undefined) };
      } catch {
        return { sent: 0, missingEmail, viaMailApp: false, error: "Could not reach the notification service." };
      }
    },
    [summary, ownerEmail, emailConfigured, data.organisationName, appUrl],
  );

  const nudge = useCallback(
    async (item: WorkItem): Promise<"sent" | "mail-app" | "no-email"> => {
      const email = ownerEmail(item.owner);
      if (!email) return "no-email";
      if (emailConfigured) {
        const response = await fetch("/api/notify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            organisation: data.organisationName,
            appUrl,
            recipients: [{ email, name: item.owner, items: [{ title: item.title, due: dueLabel(item.daysLeft), priority: item.priority, overdue: item.daysLeft < 0 }] }],
          }),
        }).catch(() => null);
        if (response?.ok && ((await response.json()) as { sent?: number }).sent) return "sent";
      }
      window.location.href = mailtoFor(email, item.owner, [item], data.organisationName, appUrl);
      return "mail-app";
    },
    [ownerEmail, emailConfigured, data.organisationName, appUrl],
  );

  // Daily email digest, sent once per day from the first browser that opens Titan with email reminders on.
  useEffect(() => {
    if (!prefs.email || !emailConfigured) return;
    if (window.localStorage.getItem(DIGEST_KEY) === localDate()) return;
    if (!summary.overdue.length && !summary.dueSoon.length) return;
    const timer = window.setTimeout(() => void sendDigest(), 3000);
    return () => window.clearTimeout(timer);
  }, [prefs.email, emailConfigured, summary, sendDigest]);

  const value: RemindersApi = {
    ...summary,
    count: summary.overdue.length + summary.dueSoon.length,
    permission,
    emailConfigured,
    enableBrowser,
    sendDigest,
    nudge,
    ownerEmail,
    lastDigest,
  };

  return <RemindersContext.Provider value={value}>{children}</RemindersContext.Provider>;
}

export function useReminders() {
  const context = useContext(RemindersContext);
  if (!context) throw new Error("useReminders must be used within RemindersProvider");
  return context;
}
