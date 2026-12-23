"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { FormError, useSubmit } from "@/components/account/AccountShell";
import { formatWhen } from "@/components/issues/shared";
import { useToast } from "@/components/ui/Toast";
import { api } from "@/state/shared-sync";
import { Message, MessageLink, MessageText } from "./shared";

export type TurnKind = MessageLink["kind"];

const linkHref = (link: MessageLink) =>
  link.kind === "decision" ? "/action-centre?tab=decisions" : `/${link.kind === "issue" ? "issues" : "commitments"}?id=${encodeURIComponent(link.id)}`;
const small = "rounded-md px-1.5 py-0.5 text-xs text-[var(--ink-3)] hover:bg-[var(--surface-2)] hover:text-[var(--ink-1)]";

export function MessageItem({ message: m, quoted, mine, compact, zone, turnKinds, onReply, onChange, onTurnInto, onJump }: {
  message: Message;
  /** The message this one answers, when it has been loaded. */
  quoted?: Message;
  mine: boolean;
  compact?: boolean;
  zone: string;
  turnKinds: TurnKind[];
  onReply?: () => void;
  onChange: (patch: Partial<Message>) => void;
  onTurnInto: (kind: TurnKind) => void;
  onJump: (id: string) => void;
}) {
  const { pushToast } = useToast();
  const { busy, error, setError, run } = useSubmit();
  const [mode, setMode] = useState<"edit" | "delete" | "turn" | null>(null);
  const [draft, setDraft] = useState("");
  const [versions, setVersions] = useState<Array<{ body: string; at: string }> | null>(null);

  const act = (action: string, patch: Partial<Message>, extra: object = {}) => {
    if (busy) return;
    void run(async () => {
      await api("/api/v1/messages", "PATCH", { id: Number(m.id), action, ...extra });
      onChange(patch);
      setMode(null);
    });
  };
  const save = (event?: FormEvent) => {
    event?.preventDefault();
    const body = draft.trim();
    if (!body) return setError("Write a message first.");
    if (body === m.body) return setMode(null);
    setVersions(null);
    act("edit", { body, editedAt: new Date().toISOString() }, { body });
  };
  const showVersions = () => {
    if (versions) return setVersions(null);
    void run(async () => setVersions((await api<{ versions: Array<{ body: string; at: string }> }>(`/api/v1/messages?versions=${m.id}`)).versions));
  };
  const copy = () =>
    void navigator.clipboard.writeText(m.body).then(
      () => pushToast("Copied"),
      () => pushToast("Could not copy. Select the text instead.", { tone: "error" }),
    );

  return (
    <li id={`m-${m.id}`} tabIndex={-1} className="space-y-1 rounded-lg px-2 py-1.5 outline-none focus:bg-[var(--accent-soft)]">
      <p className="flex flex-wrap items-baseline gap-x-2 text-xs text-[var(--ink-3)]">
        <strong className="text-[13px] text-[var(--ink-1)]">{m.author}</strong>
        <time dateTime={m.at}>{formatWhen(m.at, zone)}</time>
        {m.editedAt && !m.deleted ? <button type="button" className="underline" aria-expanded={versions !== null} disabled={busy} onClick={showVersions}>edited</button> : null}
        {m.pinned ? <span className="chip">Pinned</span> : null}
        {m.bookmarked && !compact ? <span className="chip">Saved</span> : null}
      </p>
      {m.replyTo ? (
        quoted ? (
          <button type="button" className="block w-full truncate border-l-2 border-[var(--line-strong)] pl-2 text-left text-xs text-[var(--ink-3)]" onClick={() => onJump(quoted.id)}>
            {quoted.author}: {quoted.deleted ? "This message was deleted." : quoted.body}
          </button>
        ) : (
          <p className="border-l-2 border-[var(--line-strong)] pl-2 text-xs text-[var(--ink-3)]">Reply to an earlier message</p>
        )
      ) : null}

      {m.deleted ? (
        <p className="text-sm italic text-[var(--ink-3)]">This message was deleted.</p>
      ) : mode === "edit" ? (
        <form onSubmit={save} className="space-y-2">
          <textarea
            className="input"
            rows={3}
            autoFocus
            maxLength={10000}
            aria-label="Edit your message"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.stopPropagation();
                setMode(null);
              } else if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                save();
              }
            }}
          />
          <div className="flex gap-2">
            <button type="submit" className="btn btn-sm btn-primary" disabled={busy}>Save</button>
            <button type="button" className="btn btn-sm" onClick={() => setMode(null)}>Cancel</button>
          </div>
        </form>
      ) : (
        <MessageText text={m.body} />
      )}

      {versions && !m.deleted ? (
        <div className="space-y-1 rounded-lg bg-[var(--surface-2)] p-2">
          <p className="text-xs font-semibold">Earlier versions</p>
          {versions.length ? (
            versions.map((v) => (
              <div key={v.at}>
                <p className="text-xs text-[var(--ink-3)]">Replaced {formatWhen(v.at, zone)}</p>
                <MessageText text={v.body} />
              </div>
            ))
          ) : (
            <p className="text-xs">No earlier versions.</p>
          )}
        </div>
      ) : null}

      {m.links.length ? (
        <p className="flex flex-wrap gap-1.5">
          {m.links.map((link) => (
            <Link key={`${link.kind}-${link.id}`} href={linkHref(link)} className="chip chip-ai underline">
              {link.kind === "commitment" ? "Commitment" : link.kind === "issue" ? "Issue" : "Decision"} {link.ref}
            </Link>
          ))}
        </p>
      ) : null}

      {!m.deleted && mode !== "edit" ? (
        <div className="flex flex-wrap items-center gap-1">
          {onReply ? <button type="button" className={small} onClick={onReply}>Reply</button> : null}
          {turnKinds.length ? <button type="button" className={small} aria-expanded={mode === "turn"} onClick={() => setMode(mode === "turn" ? null : "turn")}>Turn into...</button> : null}
          <button type="button" className={small} onClick={copy}>Copy</button>
          {!compact ? (
            <>
              <button type="button" className={small} disabled={busy} onClick={() => act(m.pinned ? "unpin" : "pin", { pinned: !m.pinned })}>{m.pinned ? "Unpin" : "Pin"}</button>
              <button type="button" className={small} disabled={busy} onClick={() => act(m.bookmarked ? "unbookmark" : "bookmark", { bookmarked: !m.bookmarked })}>{m.bookmarked ? "Unsave" : "Save"}</button>
            </>
          ) : null}
          {mine ? (
            <>
              <button type="button" className={small} onClick={() => { setDraft(m.body); setError(null); setMode("edit"); }}>Edit</button>
              <button type="button" className={small} onClick={() => setMode("delete")}>Delete</button>
            </>
          ) : null}
        </div>
      ) : null}
      {mode === "turn" && !m.deleted ? (
        <div role="group" aria-label="Turn this message into" className="flex flex-wrap gap-1.5">
          {turnKinds.map((kind) => (
            <button key={kind} type="button" className="btn btn-sm" onClick={() => { setMode(null); onTurnInto(kind); }}>
              {kind === "commitment" ? "Commitment" : kind === "issue" ? "Issue" : "Decision"}
            </button>
          ))}
        </div>
      ) : null}
      {mode === "delete" && !m.deleted ? (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span>Delete this message?</span>
          <button type="button" className="btn btn-sm btn-primary" disabled={busy} onClick={() => act("delete", { deleted: true, body: "", pinned: false })}>Delete</button>
          <button type="button" className="btn btn-sm" onClick={() => setMode(null)}>Keep it</button>
        </div>
      ) : null}
      <FormError message={error} />
    </li>
  );
}
