"use client";

import { KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import { FormError, useSubmit } from "@/components/account/AccountShell";
import { api } from "@/state/shared-sync";
import type { Message, Person } from "./shared";

/** The people whose "@Name" appears in the text. Longer names are matched first, so "@Ann Lee" is not also "@Ann". */
function mentioned(text: string, people: Person[]) {
  let rest = text;
  return [...people].sort((a, b) => b.name.length - a.name.length).filter((p) => {
    const tag = `@${p.name}`;
    if (!rest.includes(tag)) return false;
    rest = rest.split(tag).join(" ");
    return true;
  }).map((p) => p.id);
}

export function Composer({ conversationId, people, replyTo, onCancelReply, onSent, hint }: {
  conversationId: string; people: Person[]; replyTo: Message | null; onCancelReply: () => void; onSent: () => Promise<void>; hint?: string;
}) {
  const id = useId();
  const box = useRef<HTMLTextAreaElement>(null);
  const { busy, error, run } = useSubmit();
  const [text, setText] = useState("");
  const [caret, setCaret] = useState(0);
  const [choice, setChoice] = useState(0);
  const [dismissed, setDismissed] = useState(false);
  const answering = replyTo?.id;
  useEffect(() => {
    if (answering) box.current?.focus();
  }, [answering]);

  const typed = text.slice(0, caret).match(/(?:^|\s)@([^@\n]{0,40})$/)?.[1];
  const matches = typed === undefined || dismissed ? [] : people.filter((p) => p.name.toLowerCase().includes(typed.toLowerCase())).slice(0, 6);
  const current = Math.min(choice, matches.length - 1);

  const pick = (person: Person) => {
    const start = caret - (typed?.length ?? 0);
    const next = `${text.slice(0, start)}${person.name} ${text.slice(caret)}`;
    const at = start + person.name.length + 1;
    setText(next);
    setCaret(at);
    setDismissed(true);
    requestAnimationFrame(() => {
      box.current?.focus();
      box.current?.setSelectionRange(at, at);
    });
  };

  const send = () => {
    const body = text.trim();
    if (!body || busy) return;
    const sent = text;
    void run(async () => {
      await api("/api/v1/messages", "POST", { conversationId, body, mentions: mentioned(body, people), ...(replyTo && { replyTo: Number(replyTo.id) }) });
      setText((now) => (now === sent ? "" : now));
      onCancelReply();
      await onSent();
    });
  };

  const keys = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (matches.length) {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        setChoice((current + (event.key === "ArrowDown" ? 1 : matches.length - 1)) % matches.length);
        return;
      }
      if (event.key === "Enter" || event.key === "Tab") {
        event.preventDefault();
        pick(matches[current]);
        return;
      }
    }
    if (event.key === "Escape" && (matches.length || replyTo)) {
      // Do not also close a drawer that holds this conversation.
      event.stopPropagation();
      if (matches.length) setDismissed(true);
      else onCancelReply();
      return;
    }
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      send();
    }
  };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        send();
      }}
      className="space-y-2"
    >
      {replyTo ? (
        <div className="flex items-start gap-2 rounded-lg border-l-2 border-[var(--accent)] bg-[var(--surface-2)] px-3 py-1.5 text-xs">
          <p className="min-w-0 flex-1 truncate">Replying to <strong>{replyTo.author}</strong>: {replyTo.body}</p>
          <button type="button" className="underline" onClick={onCancelReply}>Cancel reply</button>
        </div>
      ) : null}
      <FormError message={error} />
      {matches.length ? (
        <ul id={`${id}-people`} role="listbox" aria-label="People to mention" className="rounded-xl border border-[var(--line-strong)] bg-white p-1">
          {matches.map((p, i) => (
            <li key={p.id} id={`${id}-${p.id}`} role="option" aria-selected={i === current}>
              <button type="button" tabIndex={-1} className={`w-full rounded-lg px-2 py-1 text-left text-sm ${i === current ? "bg-[var(--accent-soft)]" : ""}`} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(p)}>
                {p.name}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="flex items-end gap-2">
        <label htmlFor={id} className="sr-only">{replyTo ? "Your reply" : "Your message"}</label>
        <textarea
          id={id}
          ref={box}
          rows={2}
          maxLength={10000}
          className="input min-w-0 flex-1 resize-y"
          placeholder="Write a message. Type @ to mention someone."
          aria-describedby={`${id}-hint`}
          aria-controls={matches.length ? `${id}-people` : undefined}
          aria-activedescendant={matches.length ? `${id}-${matches[current].id}` : undefined}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setCaret(e.target.selectionStart);
            setChoice(0);
            setDismissed(false);
          }}
          onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
          onKeyDown={keys}
        />
        <button type="submit" className="btn btn-primary" disabled={busy || !text.trim()}>{busy ? "Sending..." : "Send"}</button>
      </div>
      <p id={`${id}-hint`} className="text-xs text-[var(--ink-3)]">Enter sends. Shift and Enter adds a line.{hint ? ` ${hint}` : ""}</p>
    </form>
  );
}
