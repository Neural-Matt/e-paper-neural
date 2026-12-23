"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { FormError, useSubmit } from "@/components/account/AccountShell";
import { LoadState } from "@/components/admin/shared";
import { formatWhen, useLoad } from "@/components/issues/shared";
import { PageHeader } from "@/components/ui/PageHeader";
import { cn } from "@/lib/utils";
import { api, WorkspacePayload } from "@/state/shared-sync";
import { Announcements, needsAttention } from "./Announcements";
import { ConversationDetails } from "./ConversationDetails";
import { NewConversation } from "./NewConversation";
import { Found, Saved } from "./Saved";
import { Announcement, Conversation, ConversationList, conversationName, kindLabels, usePoll } from "./shared";
import { Thread } from "./Thread";

const href = (id: string) => `/messages?id=${encodeURIComponent(id)}`;

export function MessagesScreen({ shared }: { shared: WorkspacePayload }) {
  const router = useRouter();
  const params = useSearchParams();
  const id = params.get("id");
  const announcement = params.get("announcement");
  const tab = announcement ? "announcements" : id ? "messages" : (params.get("tab") ?? "messages");
  const list = useLoad<ConversationList>("/api/v1/conversations");
  const news = useLoad<{ announcements: Announcement[] }>("/api/v1/announcements");
  const reloadList = list.reload, reloadNews = news.reload;
  usePoll(() => Promise.all([reloadList(), reloadNews()]), 20_000);
  // A notification can point at something newer than what is loaded.
  useEffect(() => {
    if (announcement) void reloadNews();
  }, [announcement, reloadNews]);
  const onActivity = useCallback(() => void reloadList(), [reloadList]);
  const [creating, setCreating] = useState(false);
  const waiting = (news.data?.announcements ?? []).filter(needsAttention).length;
  // Staff can start conversations; consultants and partners only use ones they were added to.
  const insider = shared.member.permissions.resources.people?.read === "all";

  const tabs = [
    { id: "messages", label: "Messages", to: "/messages" },
    { id: "announcements", label: waiting ? `Announcements (${waiting})` : "Announcements", to: "/messages?tab=announcements" },
    { id: "saved", label: "Saved", to: "/messages?tab=saved" },
  ];

  return (
    <div className="min-w-0 space-y-4">
      <div className={cn(id && "hidden md:block")}>
        <PageHeader
          title="Messages"
          actions={tab === "messages" && insider ? <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>New conversation</button> : null}
        />
      </div>
      <nav aria-label="Messages sections" className={cn("flex flex-wrap gap-1.5", id && "hidden md:flex")}>
        {tabs.map((t) => (
          <Link key={t.id} href={t.to} scroll={false} aria-current={t.id === tab ? "page" : undefined} className={cn("btn btn-sm", t.id === tab && "btn-primary")}>{t.label}</Link>
        ))}
      </nav>

      {tab === "saved" ? (
        <Saved zone={shared.tenant.timezone} />
      ) : tab === "announcements" ? (
        news.data ? (
          <>
            <FormError message={news.error} />
            <Announcements items={news.data.announcements} shared={shared} openId={announcement} reload={reloadNews} />
          </>
        ) : (
          <LoadState error={news.error} retry={() => void reloadNews()} />
        )
      ) : !list.data ? (
        <LoadState error={list.error} retry={() => void reloadList()} />
      ) : (
        <>
          <FormError message={list.error} />
          <div className="grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-[18rem_minmax(0,1fr)]">
            <aside aria-label="Conversations" className={cn("min-w-0", id && "hidden md:block")}>
              <Conversations data={list.data} shared={shared} selected={id} reload={reloadList} />
            </aside>
            <section aria-label="Conversation" className={cn("card flex h-[calc(100dvh-6rem)] min-h-[26rem] min-w-0 flex-col overflow-hidden md:h-[calc(100dvh-13rem)]", !id && "hidden md:flex")}>
              {id ? (
                <Opened key={id} id={id} data={list.data} shared={shared} reload={reloadList} onActivity={onActivity} />
              ) : (
                <p className="m-auto p-4 text-sm text-[var(--ink-3)]">Choose a conversation.</p>
              )}
            </section>
          </div>
        </>
      )}
      {creating ? (
        <NewConversation
          shared={shared}
          onClose={() => setCreating(false)}
          onStarted={async (started) => {
            await reloadList();
            setCreating(false);
            router.push(href(started), { scroll: false });
          }}
        />
      ) : null}
    </div>
  );
}

function Conversations({ data, shared, selected, reload }: { data: ConversationList; shared: WorkspacePayload; selected: string | null; reload: () => Promise<void> }) {
  const router = useRouter();
  const join = useSubmit();
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  useEffect(() => {
    const timer = window.setTimeout(() => setQuery(search.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [search]);
  const found = useLoad<{ results: Found[] }>(query.length > 1 ? `/api/v1/messages/search?q=${encodeURIComponent(query)}` : null);
  const me = shared.member.id;
  const words = search.trim().toLowerCase();
  const matches = (name: string) => !words || name.toLowerCase().includes(words);
  const mine = data.conversations.filter((c) => matches(conversationName(c, me)));
  const active = mine.filter((c) => !c.hidden && !c.archivedAt);
  const away = mine.filter((c) => c.hidden || c.archivedAt);
  const channels = data.channels.filter((c) => matches(c.name));

  const item = (c: Conversation) => (
    <li key={c.id}>
      <Link href={href(c.id)} scroll={false} aria-current={c.id === selected ? "page" : undefined} className={cn("block rounded-xl px-3 py-2 row-hover", c.id === selected && "bg-[var(--accent-soft)]")}>
        <span className="flex items-center gap-2">
          <span className={cn("min-w-0 flex-1 truncate text-sm", c.unread && c.id !== selected ? "font-semibold" : "font-medium")}>{conversationName(c, me)}</span>
          {c.unread && c.id !== selected ? <span className="chip chip-ai">{c.unread}<span className="sr-only"> unread</span></span> : null}
        </span>
        <span className="block truncate text-xs text-[var(--ink-3)]">
          {kindLabels[c.kind]}{c.archivedAt ? " · Archived" : c.hidden ? " · Hidden" : ""}{c.lastMessageAt ? ` · ${formatWhen(c.lastMessageAt, shared.tenant.timezone)}` : ""}
        </span>
      </Link>
    </li>
  );

  return (
    <div className="space-y-3 md:h-[calc(100dvh-13rem)] md:min-h-[26rem] md:overflow-y-auto md:pr-1">
      <input type="search" className="input" aria-label="Search conversations and messages" placeholder="Search" value={search} onChange={(e) => setSearch(e.target.value)} />
      {active.length ? <ul className="card p-1">{active.map(item)}</ul> : <p className="text-sm text-[var(--ink-3)]">{words ? "No conversation names match." : "No conversations yet."}</p>}
      {channels.length ? (
        <section>
          <h3 className="kicker mb-1">Open channels</h3>
          <FormError message={join.error} />
          <ul className="card p-1">
            {channels.map((c) => (
              <li key={c.id} className="flex items-center gap-2 px-3 py-2">
                <Link href={href(c.id)} scroll={false} className="min-w-0 flex-1 truncate text-sm underline-offset-2 hover:underline">{c.name}</Link>
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={join.busy}
                  aria-label={`Join ${c.name}`}
                  onClick={() =>
                    void join.run(async () => {
                      await api("/api/v1/conversations", "PATCH", { id: c.id, action: "join" });
                      await reload();
                      router.push(href(c.id), { scroll: false });
                    })
                  }
                >
                  Join
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {away.length ? (
        <details>
          <summary className="cursor-pointer text-sm font-medium">Hidden and archived ({away.length})</summary>
          <ul className="card mt-2 p-1">{away.map(item)}</ul>
        </details>
      ) : null}
      {words.length > 1 ? (
        <section aria-live="polite">
          <h3 className="kicker mb-1">Messages</h3>
          <FormError message={found.error} />
          {!found.data ? (
            found.error ? null : <p className="text-sm text-[var(--ink-3)]">Searching...</p>
          ) : found.data.results.length ? (
            <ul className="card p-1">
              {found.data.results.map((r) => (
                <li key={r.id}>
                  <Link href={href(r.conversationId)} scroll={false} className="block rounded-xl px-3 py-2 row-hover">
                    <span className="block truncate text-xs text-[var(--ink-3)]">{r.author}{r.name ? ` in ${r.name}` : ""} · {formatWhen(r.at, shared.tenant.timezone)}</span>
                    <span className="line-clamp-2 text-sm [overflow-wrap:anywhere]">{r.body}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-[var(--ink-3)]">No messages match.</p>
          )}
        </section>
      ) : null}
    </div>
  );
}

function Opened({ id, data, shared, reload, onActivity }: { id: string; data: ConversationList; shared: WorkspacePayload; reload: () => Promise<void>; onActivity: () => void }) {
  const router = useRouter();
  const join = useSubmit();
  const [details, setDetails] = useState(false);
  const me = shared.member.id;
  const c = data.conversations.find((x) => x.id === id);
  const channel = data.channels.find((x) => x.id === id);
  const name = c ? conversationName(c, me) : (channel?.name ?? "Conversation");

  return (
    <>
      <header className="flex items-center gap-2 border-b border-[var(--line)] px-3 py-2">
        <Link href="/messages" scroll={false} className="btn btn-ghost p-1.5 md:hidden" aria-label="Back to conversations">
          <ArrowLeft className="h-4 w-4" aria-hidden />
        </Link>
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-sm font-semibold">{name}</h3>
          <p className="truncate text-xs text-[var(--ink-3)]">{c ? c.topic || `${c.members?.length ?? 0} people` : channel?.topic}</p>
        </div>
        {c ? <button type="button" className="btn btn-sm" onClick={() => setDetails(true)}>Details</button> : null}
        {channel ? (
          <button
            type="button"
            className="btn btn-sm btn-primary"
            disabled={join.busy}
            onClick={() => void join.run(async () => {
              await api("/api/v1/conversations", "PATCH", { id, action: "join" });
              await reload();
            })}
          >
            Join
          </button>
        ) : null}
      </header>
      {join.error ? <div className="p-2"><FormError message={join.error} /></div> : null}
      <Thread conversationId={id} shared={shared} people={(c?.members ?? []).filter((m) => m.id !== me)} onActivity={onActivity} />
      {details && c ? (
        <ConversationDetails
          c={c}
          shared={shared}
          onClose={() => setDetails(false)}
          onChanged={reload}
          onLeft={async () => {
            router.replace("/messages", { scroll: false });
            await reload();
          }}
        />
      ) : null}
    </>
  );
}
