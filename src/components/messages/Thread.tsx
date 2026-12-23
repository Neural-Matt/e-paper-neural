"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { FormError } from "@/components/account/AccountShell";
import { LoadState } from "@/components/admin/shared";
import { scopeFor } from "@/server/permissions";
import { api, RequestError, WorkspacePayload } from "@/state/shared-sync";
import { Composer } from "./Composer";
import { MessageItem, TurnKind } from "./MessageItem";
import { Message, MessagePage, Person, usePoll } from "./shared";
import { TurnInto } from "./TurnInto";

type Loaded = MessagePage;

/** Adds a page to what is already shown. `earlier` is a page of older messages. */
function merge(prev: Loaded | null, page: MessagePage, earlier: boolean): Loaded {
  if (!prev) return page;
  const newest = prev.messages.at(-1), first = page.messages[0];
  // A full page that starts after everything shown may have skipped some, so start again from it.
  if (!earlier && page.more && newest && first && Number(first.id) > Number(newest.id)) return page;
  const byId = new Map(prev.messages.map((m) => [m.id, m]));
  for (const m of page.messages) byId.set(m.id, m);
  return { messages: [...byId.values()].sort((a, b) => Number(a.id) - Number(b.id)), more: earlier ? page.more : prev.more, canPost: page.canPost, pinned: page.pinned ?? prev.pinned };
}

/** One conversation: its messages and the box to write in. Give it a `key` of the conversation id. */
export function Thread({ conversationId, people, shared, compact, onActivity }: {
  conversationId: string;
  /** Who can be mentioned. */
  people: Person[];
  shared: WorkspacePayload;
  compact?: boolean;
  /** Called when messages arrive or are sent, so unread counts can be refreshed. */
  onActivity?: () => void;
}) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [gone, setGone] = useState(false);
  const [loadingEarlier, setLoadingEarlier] = useState(false);
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [turning, setTurning] = useState<{ kind: TurnKind; message: Message } | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const fromBottom = useRef<number | null>(null);
  const activity = useRef(onActivity);
  useEffect(() => {
    activity.current = onActivity;
  });

  const load = useCallback(
    (query = "", earlier = false) =>
      api<MessagePage>(`/api/v1/messages?conversation=${encodeURIComponent(conversationId)}${query}`).then(
        (page) => {
          // Keeps the reading position when older messages are added above it.
          if (earlier && list.current) fromBottom.current = list.current.scrollHeight - list.current.scrollTop;
          setLoaded((prev) => merge(prev, page, earlier));
          setError(null);
          setGone(false);
          return page;
        },
        (caught: Error) => {
          setError(caught.message);
          if (caught instanceof RequestError && caught.status === 404) {
            setLoaded(null);
            setGone(true);
          }
          return null;
        },
      ),
    [conversationId],
  );
  const latest = useCallback(() => load().then((page) => { if (page) activity.current?.(); }), [load]);
  useEffect(() => {
    void latest();
  }, [latest]);

  const newestId = loaded?.messages.at(-1)?.id;
  usePoll(() => (gone ? null : load(newestId ? `&after=${newestId}` : "").then((page) => { if (page?.messages.length) activity.current?.(); })), 5000);
  // `after` brings only new messages, so the latest page is read again to show edits and deletions.
  usePoll(() => (gone ? null : load()), 30_000);

  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    if (fromBottom.current !== null) {
      el.scrollTop = el.scrollHeight - fromBottom.current;
      fromBottom.current = null;
    } else if (atBottom.current) el.scrollTop = el.scrollHeight;
  }, [loaded?.messages]);

  if (!loaded) {
    return gone ? <div className="p-4"><FormError message={error} /></div> : <div className="p-4"><LoadState error={error} retry={() => void latest()} /></div>;
  }

  const { messages, more, canPost } = loaded;
  const oldest = messages[0];
  const earlier = () => {
    if (loadingEarlier || !oldest) return;
    setLoadingEarlier(true);
    atBottom.current = false;
    void load(`&before=${oldest.id}`, true).finally(() => setLoadingEarlier(false));
  };
  const patch = (id: string, change: Partial<Message>) =>
    setLoaded((prev) => prev && { ...prev, messages: prev.messages.map((m) => (m.id === id ? { ...m, ...change } : m)) });
  const jump = (id: string) => {
    const el = document.getElementById(`m-${id}`);
    el?.scrollIntoView({ block: "center" });
    el?.focus({ preventScroll: true });
  };
  const mayWrite = (collection: "actions" | "decisions") => scopeFor(shared.member.permissions, collection, "write") !== "none";
  const turnKinds: TurnKind[] = compact ? [] : ([
    ["commitment", mayWrite("actions")],
    ["issue", (shared.member.permissions.resources.issues?.write ?? "none") !== "none"],
    ["decision", mayWrite("decisions")],
  ] as Array<[TurnKind, boolean]>).filter(([, ok]) => ok).map(([kind]) => kind);
  const shown = new Set(messages.map((m) => m.id));
  const pinned = [...(loaded.pinned ?? []).filter((m) => !shown.has(m.id)), ...messages.filter((m) => m.pinned)];

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      {pinned.length && !compact ? (
        <details className="border-b border-[var(--line)] px-3 pb-2 text-sm">
          <summary className="cursor-pointer text-xs font-semibold">Pinned ({pinned.length})</summary>
          <ul className="mt-1 max-h-28 overflow-y-auto">
            {pinned.map((m) => (
              <li key={m.id}>
                {shown.has(m.id) ? (
                  <button type="button" className="block w-full truncate text-left text-xs underline" onClick={() => jump(m.id)}>{m.author}: {m.body}</button>
                ) : (
                  <p className="text-xs [overflow-wrap:anywhere]">{m.author}: {m.body}</p>
                )}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      <div
        ref={list}
        role="log"
        aria-label="Messages"
        tabIndex={0}
        onScroll={(e) => (atBottom.current = e.currentTarget.scrollHeight - e.currentTarget.scrollTop - e.currentTarget.clientHeight < 60)}
        className={`overflow-y-auto overflow-x-hidden px-1 ${compact ? "max-h-80" : "min-h-0 flex-1"}`}
      >
        {more ? (
          <p className="py-1 text-center">
            <button type="button" className="btn btn-sm" disabled={loadingEarlier} onClick={earlier}>{loadingEarlier ? "Loading..." : "Load earlier messages"}</button>
          </p>
        ) : null}
        {messages.length ? (
          <ol className="space-y-1">
            {messages.map((m) => (
              <MessageItem
                key={m.id}
                message={m}
                quoted={m.replyTo ? messages.find((x) => x.id === m.replyTo) : undefined}
                mine={m.authorId === shared.member.id}
                compact={compact}
                zone={shared.tenant.timezone}
                turnKinds={turnKinds}
                onReply={canPost ? () => setReplyTo(m) : undefined}
                onChange={(change) => patch(m.id, change)}
                onTurnInto={(kind) => setTurning({ kind, message: m })}
                onJump={jump}
              />
            ))}
          </ol>
        ) : (
          <p className="p-3 text-sm text-[var(--ink-3)]">No messages yet.</p>
        )}
      </div>
      <div className={compact ? "space-y-2" : "space-y-2 border-t border-[var(--line)] px-3 py-2"}>
        <FormError message={error} />
        {canPost ? (
          <Composer
            conversationId={conversationId}
            people={people}
            replyTo={replyTo}
            onCancelReply={() => setReplyTo(null)}
            onSent={async () => {
              atBottom.current = true;
              await latest();
            }}
            hint={compact ? "Only people who can see this record are told when you mention them." : undefined}
          />
        ) : (
          <p className="text-sm text-[var(--ink-3)]">This conversation is archived. You can read it, but not add to it.</p>
        )}
      </div>
      {turning ? (
        <TurnInto
          kind={turning.kind}
          message={turning.message}
          shared={shared}
          onClose={() => setTurning(null)}
          onLinked={(links) => {
            const id = turning.message.id;
            setLoaded((prev) => prev && { ...prev, messages: prev.messages.map((m) => (m.id === id ? { ...m, links: [...m.links, ...links] } : m)) });
          }}
        />
      ) : null}
    </div>
  );
}
