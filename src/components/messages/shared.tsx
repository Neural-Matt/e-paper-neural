"use client";

import { Fragment, ReactNode, useEffect, useRef } from "react";

// Shapes returned by GET /api/v1/conversations, /messages and /announcements.
export interface Person { id: string; name: string }
export interface Conversation {
  id: string; kind: "direct" | "group" | "channel"; name: string; topic: string; open: boolean; archivedAt: string | null;
  lastMessageAt: string | null; isOwner: boolean; hidden: boolean; unread: number; members: Person[] | null;
}
export interface Channel { id: string; name: string; topic: string }
export interface ConversationList { conversations: Conversation[]; channels: Channel[] }
export interface MessageLink { kind: "commitment" | "issue" | "decision"; id: string; ref: string }
export interface Message {
  id: string; authorId: string; author: string; body: string; replyTo: string | null; mentions: string[] | null; pinned: boolean;
  editedAt: string | null; deleted: boolean; at: string; bookmarked: boolean; links: MessageLink[];
}
export interface MessagePage { messages: Message[]; more: boolean; canPost: boolean; /** Sent with the latest page only. */ pinned?: Array<Pick<Message, "id" | "author" | "body">> }
export interface Announcement {
  id: string; kind: string; title: string; body: string; mustAcknowledge: boolean; publishAt: string; expiresAt: string | null; withdrawnAt: string | null;
  author: string; unit: string | null; readAt: string | null; acknowledgedAt: string | null; scheduled: boolean; forMe: boolean;
  audience: number | null; acknowledged: number | null; outstanding: string[] | null; confirmed: Array<{ name: string; at: string }> | null;
}

export const kindLabels = { direct: "Direct message", group: "Group", channel: "Channel" } as const;

export function conversationName(c: Conversation, me: string) {
  const others = (c.members ?? []).filter((m) => m.id !== me).map((m) => m.name).join(", ");
  if (c.kind === "direct") return others || "Direct message";
  return c.name || others || "Group";
}

/** Plain text, with only http and https addresses made clickable. */
export function MessageText({ text, className = "" }: { text: string; className?: string }) {
  // The capturing group puts every address at an odd position.
  const parts = text.split(/(https?:\/\/[^\s<>"]+)/gi);
  return (
    <p className={`whitespace-pre-wrap text-sm [overflow-wrap:anywhere] ${className}`}>
      {parts.map((part, i): ReactNode => {
        if (i % 2 === 0) return <Fragment key={i}>{part}</Fragment>;
        // Punctuation that ends a sentence is not part of the address.
        const url = part.replace(/[.,;:!?'")\]]+$/, "");
        return (
          <Fragment key={i}>
            <a href={url} target="_blank" rel="noopener noreferrer" className="text-[var(--accent-ink)] underline">{url}</a>
            {part.slice(url.length)}
          </Fragment>
        );
      })}
    </p>
  );
}

/** Runs `task` every so often, but only while the page can be seen. */
export function usePoll(task: () => unknown, ms: number) {
  const latest = useRef(task);
  useEffect(() => {
    latest.current = task;
  });
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void latest.current();
    }, ms);
    return () => window.clearInterval(timer);
  }, [ms]);
}
