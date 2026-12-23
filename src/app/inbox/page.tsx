"use client";

import { useState } from "react";
import { FormError, useSubmit } from "@/components/account/AccountShell";
import { LoadState } from "@/components/admin/shared";
import { Action, Notice, NotificationItem } from "@/components/inbox/NotificationItem";
import { Preferences } from "@/components/inbox/Preferences";
import { useLoad } from "@/components/issues/shared";
import { PageHeader } from "@/components/ui/PageHeader";
import { cn } from "@/lib/utils";
import { useDemoStore } from "@/state/demo-store";
import { api } from "@/state/shared-sync";

const categories = ["Tasks", "Approvals", "Decisions", "Mentions", "Messages", "Flags", "Updates", "System"];
const filters = ["All", "Unread", ...categories, "Snoozed", "Archived"];

export default function InboxPage() {
  const { shared } = useDemoStore();
  const { data, at, error, reload } = useLoad<{ notifications: Notice[] }>(shared ? "/api/v1/notifications?view=all" : null);
  const { busy, error: actionError, run } = useSubmit();
  const [filter, setFilter] = useState("All");

  if (!shared) {
    return (
      <div className="mx-auto max-w-2xl space-y-5">
        <PageHeader title="Inbox" />
        <p className="card card-pad text-sm text-[var(--ink-2)]">
          Notifications need a shared workspace, where people sign in. This workspace is saved only in this browser.
        </p>
      </div>
    );
  }

  const notices = data?.notifications ?? [];
  const snoozed = (n: Notice) => !n.archived_at && Boolean(n.snoozed_until) && Date.parse(n.snoozed_until!) > at;
  const matches = (n: Notice, name: string) => {
    if (name === "Archived") return Boolean(n.archived_at);
    if (name === "Snoozed") return snoozed(n);
    if (n.archived_at || snoozed(n)) return false;
    if (name === "Unread") return !n.read_at;
    return name === "All" || n.category === name.toLowerCase();
  };
  const shown = notices.filter((n) => matches(n, filter));
  const unread = notices.filter((n) => matches(n, "Unread")).map((n) => n.id);

  const act = (ids: string[], action: Action, until?: string) =>
    void run(async () => {
      await api("/api/v1/notifications", "POST", { ids, action, until });
      await reload();
    });

  return (
    <div className="min-w-0 space-y-5">
      <PageHeader
        title="Inbox"
        description="Snoozing or archiving a message does not change any deadline."
        actions={
          <button type="button" className="btn" disabled={busy || !unread.length} onClick={() => act(unread, "read")}>Mark all read</button>
        }
      />
      {!data ? (
        <LoadState error={error} retry={() => void reload()} />
      ) : (
        <>
          <FormError message={actionError ?? error} />
          <div role="group" aria-label="Filter notifications" className="flex flex-wrap gap-1.5">
            {filters.map((name) => (
              <button key={name} type="button" aria-pressed={name === filter} className={cn("btn btn-sm", name === filter && "btn-primary")} onClick={() => setFilter(name)}>
                {name} <span className="tabular-nums">{notices.filter((n) => matches(n, name)).length}</span>
              </button>
            ))}
          </div>
          <section aria-label={`${filter} notifications`} className="card overflow-hidden">
            {shown.length ? (
              <ul>
                {shown.map((n) => (
                  <NotificationItem key={n.id} notice={n} snoozed={snoozed(n)} zone={shared.tenant.timezone} busy={busy} act={(action, until) => act([n.id], action, until)} />
                ))}
              </ul>
            ) : (
              <p className="px-4 py-8 text-center text-sm text-[var(--ink-3)]">{notices.length ? "Nothing here." : "No notifications yet."}</p>
            )}
          </section>
          {notices.length >= 300 ? <p className="text-xs text-[var(--ink-3)]">Showing the newest 300 notifications.</p> : null}
        </>
      )}
      <Preferences />
    </div>
  );
}
