"use client";

import Link from "next/link";
import { useState } from "react";
import { FormError } from "@/components/account/AccountShell";
import { awaitsReviewBy, Commitment, commitmentLink, formatDay, formatWhen, isFinished, useLoad } from "@/components/commitments/shared";
import { PageHeader } from "@/components/ui/PageHeader";
import { useDemoStore } from "@/state/demo-store";
import type { WorkspacePayload } from "@/state/shared-sync";

interface Issue { id: string; ref: string; title: string; severity: string; status: string; mine: { owner: boolean; reporter: boolean } }
interface Notice { id: string; title: string; link: string; read_at: string | null; created_at: string }
interface Item { key: string; href: string; title: string; meta: string; flag?: string }

const issueStatus: Record<string, string> = { raised: "Not yet acknowledged", acknowledged: "Acknowledged", in_progress: "In progress", resolved: "Waiting to be closed" };
const DAY = 86_400_000;

function Card({ title, items }: { title: string; items: Item[] }) {
  if (!items.length) return null;
  return (
    <section className="card min-w-0 overflow-hidden">
      <h3 className="border-b border-[var(--line)] px-4 py-3 text-sm font-semibold">{title} ({items.length})</h3>
      <ul className="max-h-80 overflow-y-auto">
        {items.map((item) => (
          <li key={item.key} className="border-t border-[var(--line)] first:border-t-0">
            <Link href={item.href} className="block px-4 py-2.5 row-hover">
              <span className="block break-words text-sm font-medium">{item.title}</span>
              <span className="block text-xs text-[var(--ink-3)]">
                {item.meta} {item.flag ? <span className="chip chip-critical">{item.flag}</span> : null}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function WorkspaceScreen({ shared }: { shared: WorkspacePayload }) {
  const { data } = useDemoStore();
  const commitments = useLoad<{ commitments: Commitment[] }>("/api/v1/commitments");
  const issues = useLoad<{ issues: Issue[] }>("/api/v1/issues");
  const notices = useLoad<{ notifications: Notice[] }>("/api/v1/notifications");
  const sources = [commitments, issues, notices];
  const loading = sources.some((s) => !s.data && !s.error);
  const errors = [...new Set(sources.map((s) => s.error).filter((e): e is string => Boolean(e)))];

  const me = shared.member.id;
  const myName = shared.members.find((m) => m.id === me)?.name ?? shared.user.name;
  const isMe = (name?: string) => name?.trim().toLowerCase() === myName.toLowerCase();
  const [now] = useState(() => Date.now());
  // Dates are judged in the organisation's time zone, as the server does.
  const day = (offset: number) => new Intl.DateTimeFormat("en-CA", { timeZone: shared.tenant.timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now + offset * DAY);
  const today = day(0), nextWeek = day(7), fortnightAgo = day(-14);

  const all = commitments.data?.commitments ?? [];
  const mine = all.filter((c) => c.ownerId === me);
  const open = mine.filter((c) => !isFinished(c));
  const item = (c: Commitment, meta = `${c.ref} · due ${formatDay(c.data.dueDate)}`): Item => ({
    key: c.id, href: commitmentLink(c.id), title: c.data.title || c.ref, meta, flag: c.overdue ? "Overdue" : undefined,
  });
  const due = (c: Commitment) => (c.data.dueDate ?? "").slice(0, 10);
  const doneAt = (c: Commitment) => c.completedAt ?? c.verifiedAt ?? "";

  const sections: Array<{ title: string; items: Item[] }> = [
    { title: "Needs my confirmation", items: open.filter((c) => c.state === "awaiting_acknowledgement").map((c) => item(c)) },
    { title: "Overdue", items: open.filter((c) => c.overdue).map((c) => item(c)) },
    { title: "Due this week", items: open.filter((c) => !c.overdue && due(c) >= today && due(c) <= nextWeek).map((c) => item(c)) },
    { title: "Waiting for my review", items: all.filter((c) => awaitsReviewBy(c, me)).map((c) => item(c, `${c.ref} · from ${c.data.owner || "nobody"}`)) },
    {
      title: "My open issues",
      items: (issues.data?.issues ?? [])
        // A resolved issue still needs the person who reported it.
        .filter((i) => ((i.mine.owner || i.mine.reporter) && ["raised", "acknowledged", "in_progress"].includes(i.status)) || (i.mine.reporter && i.status === "resolved"))
        .map((i) => ({ key: i.id, href: `/issues?id=${encodeURIComponent(i.id)}`, title: i.title, meta: `${i.ref} · ${i.severity} · ${issueStatus[i.status] ?? i.status}` })),
    },
    {
      title: "Unread notifications",
      items: (notices.data?.notifications ?? [])
        .filter((n) => !n.read_at)
        // Only links inside Titan.
        .map((n) => ({ key: n.id, href: /^\/(?![/\\])/.test(n.link) ? n.link : "/workspace", title: n.title, meta: formatWhen(n.created_at) })),
    },
    {
      title: "My projects and KPIs",
      items: [
        ...data.projects.filter((p) => isMe(p.owner)).map((p) => ({ key: `p:${p.id}`, href: "/projects", title: p.name, meta: `Project · ${p.status} · ${p.progress}%` })),
        ...data.kpis.filter((k) => isMe(k.owner)).map((k) => ({ key: `k:${k.id}`, href: "/", title: k.label, meta: `KPI · ${k.value}` })),
      ],
    },
    {
      title: "Recently completed",
      items: mine
        .filter((c) => (c.state === "completed" || c.state === "verified_closed") && doneAt(c).slice(0, 10) >= fortnightAgo)
        .sort((a, b) => doneAt(b).localeCompare(doneAt(a)))
        .slice(0, 5)
        .map((c) => item(c, `${c.ref} · finished ${formatDay(doneAt(c))}`)),
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader title="My Workspace" description="What needs you now." />
      {errors.map((message) => <FormError key={message} message={message} />)}
      {errors.length ? <button type="button" className="btn" onClick={() => sources.forEach((s) => void s.reload())}>Try again</button> : null}
      {loading ? (
        <p role="status" className="card card-pad text-sm text-[var(--ink-3)]">Loading...</p>
      ) : (
        <>
          <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
            {sections.map((s) => <Card key={s.title} {...s} />)}
          </div>
          {!errors.length && sections.every((s) => !s.items.length) ? (
            <p className="card card-pad text-sm text-[var(--ink-2)]">Nothing needs you at the moment. New work and messages will appear here.</p>
          ) : null}
        </>
      )}
    </div>
  );
}
