"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useDemoStore } from "@/state/demo-store";
import { api } from "@/state/shared-sync";

interface Notice { id: string; title: string; body: string; link: string | null; read_at: string | null; created_at: string }

/** Notifications created by the server, including while nobody had Titan open. */
export function useInbox() {
  const enabled = useDemoStore().shared !== null;
  const [notices, setNotices] = useState<Notice[]>([]);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    const load = () => api<{ notifications: Notice[] }>("/api/v1/notifications").then((r) => alive && setNotices(r.notifications), () => undefined);
    void load();
    const timer = window.setInterval(load, 60_000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [enabled]);
  const markRead = useCallback(async (ids: string[]) => {
    if (!ids.length) return;
    await api("/api/v1/notifications", "POST", { ids });
    setNotices((prev) => prev.map((n) => (ids.includes(n.id) ? { ...n, read_at: n.read_at ?? new Date().toISOString() } : n)));
  }, []);
  return { enabled, notices, unread: notices.filter((n) => !n.read_at).length, markRead };
}

export function InboxList({ inbox, onNavigate }: { inbox: ReturnType<typeof useInbox>; onNavigate: () => void }) {
  const unread = inbox.notices.filter((n) => !n.read_at).map((n) => n.id);
  return (
    <>
      <ul className="max-h-80 overflow-y-auto">
        {inbox.notices.length === 0 ? <li className="p-4 text-sm text-[var(--ink-3)]">No notifications yet.</li> : null}
        {inbox.notices.map((n) => (
          <li key={n.id} className="border-b border-[var(--line)] last:border-0">
            <Link href={n.link ?? "/"} className="block px-3 py-2.5 hover:bg-[var(--surface-2)]" onClick={() => { onNavigate(); void inbox.markRead([n.id]).catch(() => undefined); }}>
              <p className={`text-sm text-[var(--ink-1)] ${n.read_at ? "" : "font-semibold"}`}>{n.title}</p>
              <p className="text-xs text-[var(--ink-3)]">{n.body}</p>
            </Link>
          </li>
        ))}
      </ul>
      {unread.length ? (
        <button className="w-full border-t border-[var(--line)] px-3 py-2 text-left text-xs font-medium text-[var(--accent)]" onClick={() => void inbox.markRead(unread).catch(() => undefined)}>
          Mark all read
        </button>
      ) : null}
    </>
  );
}
