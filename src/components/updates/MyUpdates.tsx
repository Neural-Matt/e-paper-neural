"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { FormError, useSubmit } from "@/components/account/AccountShell";
import { formatWhen, TextArea } from "@/components/issues/shared";
import { useToast } from "@/components/ui/Toast";
import { cn } from "@/lib/utils";
import { api } from "@/state/shared-sync";
import { Dictate } from "./Dictate";
import { Entry, formatPeriod, Purpose, Status, statusChip, statusLabels } from "./shared";

export interface Draft { answers: Record<string, string>; status: Status | null }

export function MyUpdates({ entries, openId, zone, drafts, setDraft, reload }: {
  entries: Entry[]; openId: string | null; zone: string;
  /** What has been typed but not saved, by update. Kept while moving between updates. */
  drafts: Record<string, Draft>;
  setDraft: (id: string, change: (now: Draft) => Draft, saved: Draft) => void;
  reload: () => Promise<void>;
}) {
  const due = entries.filter((e) => !e.submittedAt);
  const done = entries.filter((e) => e.submittedAt);
  const selected = openId ? entries.find((e) => e.id === openId) : due[0];

  const item = (e: Entry) => (
    <li key={e.id}>
      <Link href={`/updates?id=${encodeURIComponent(e.id)}`} scroll={false} aria-current={e.id === selected?.id ? "page" : undefined} className={cn("block rounded-xl px-3 py-2 row-hover", e.id === selected?.id && "bg-[var(--accent-soft)]")}>
        <span className="block text-sm font-medium [overflow-wrap:anywhere]">{e.name}</span>
        <span className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--ink-3)]">
          {e.submittedAt ? `Submitted ${formatWhen(e.submittedAt, zone)}` : `Due ${formatWhen(e.dueAt, zone)}`}
          {e.missing ? <span className="chip chip-critical">Late</span> : null}
        </span>
      </Link>
    </li>
  );

  if (!entries.length) return <p className="card card-pad text-sm text-[var(--ink-3)]">Nobody has asked you for an update yet.</p>;

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-[17rem_minmax(0,1fr)]">
      <aside aria-label="Your updates" className="min-w-0 space-y-3">
        <section>
          <h3 className="kicker mb-1">Due</h3>
          {due.length ? <ul className="card p-1">{due.map(item)}</ul> : <p className="text-sm text-[var(--ink-3)]">Nothing is due.</p>}
        </section>
        {done.length ? (
          <details open={Boolean(selected?.submittedAt) || undefined}>
            <summary className="cursor-pointer text-sm font-medium">Submitted ({done.length})</summary>
            <ul className="card mt-2 p-1">{done.map(item)}</ul>
          </details>
        ) : null}
      </aside>
      <div className="min-w-0">
        {selected ? (
          selected.submittedAt ? (
            <ReadOnly key={selected.id} entry={selected} zone={zone} />
          ) : (
            <UpdateForm key={selected.id} entry={selected} zone={zone} draft={drafts[selected.id]} setDraft={setDraft} reload={reload} />
          )
        ) : (
          <p className="card card-pad text-sm text-[var(--ink-3)]">{openId ? "That update is not one of yours, or is no longer available." : "Choose an update to read it."}</p>
        )}
      </div>
    </div>
  );
}

function ReadOnly({ entry, zone }: { entry: Entry; zone: string }) {
  return (
    <article className="card card-pad space-y-4">
      <div className="space-y-1">
        <h3 className="text-lg font-semibold">{entry.name}</h3>
        <p className="text-xs text-[var(--ink-3)]">For {formatPeriod(entry.period)}. Submitted {formatWhen(entry.submittedAt!, zone)}. It can no longer be changed.</p>
        {entry.status ? <span className={statusChip(entry.status)}>{statusLabels[entry.status]}</span> : null}
      </div>
      {entry.questions.map((q) => (
        <section key={q.key}>
          <h4 className="text-sm font-semibold">{q.label}</h4>
          <p className="whitespace-pre-wrap text-sm text-[var(--ink-2)] [overflow-wrap:anywhere]">{entry.answers?.[q.key] || "No answer."}</p>
        </section>
      ))}
    </article>
  );
}

const add = (text: string, more: string) => (text.trim() ? `${text.replace(/\s+$/, "")}\n${more}` : more).slice(0, 8000);

function UpdateForm({ entry, zone, draft, setDraft, reload }: {
  entry: Entry; zone: string; draft?: Draft; setDraft: (id: string, change: (now: Draft) => Draft, saved: Draft) => void; reload: () => Promise<void>;
}) {
  const { pushToast } = useToast();
  const { busy, error, run } = useSubmit();
  const fill = useSubmit();
  const [filled, setFilled] = useState<string | null>(null);
  const saved: Draft = { answers: entry.answers ?? {}, status: entry.status };
  const value = draft ?? saved;
  const change = (next: (now: Draft) => Draft) => setDraft(entry.id, next, saved);
  const answer = (key: string, next: (now: string) => string) => change((now) => ({ ...now, answers: { ...now.answers, [key]: next(now.answers[key] ?? "") } }));

  const send = (submit: boolean) => {
    if (busy) return;
    void run(async () => {
      await api("/api/v1/updates", "POST", { id: entry.id, answers: value.answers, status: value.status, submit });
      pushToast(submit ? "Update submitted" : "Draft saved");
      await reload();
    });
  };

  const fromTitan = () => {
    if (fill.busy) return;
    setFilled(null);
    void fill.run(async () => {
      const { facts } = await api<{ facts: Partial<Record<Purpose, string[]>> }>(`/api/v1/updates?facts=${encodeURIComponent(entry.id)}`);
      // Each set of facts goes to the first question with that purpose, below anything already written.
      const found = Object.entries(facts).flatMap(([purpose, lines]) => {
        const q = entry.questions.find((x) => x.purpose === purpose);
        return q && lines.length ? [{ key: q.key, lines }] : [];
      });
      for (const { key, lines } of found) {
        answer(key, (now) => {
          const fresh = lines.filter((line) => !now.includes(line));
          return fresh.length ? add(now, fresh.join("\n")) : now;
        });
      }
      setFilled(found.length ? "Added what Titan knows below your own words. Check it before you submit." : "Titan has nothing to add for these questions.");
    });
  };

  return (
    <form
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        send(true);
      }}
      className="card card-pad space-y-4"
    >
      <div className="flex flex-wrap items-start gap-2">
        <div className="mr-auto min-w-0">
          <h3 className="text-lg font-semibold">{entry.name}</h3>
          <p className="text-xs text-[var(--ink-3)]">For {formatPeriod(entry.period)}. Due {formatWhen(entry.dueAt, zone)}.</p>
        </div>
        <button type="button" className="btn btn-sm" disabled={fill.busy} onClick={fromTitan}>{fill.busy ? "Filling..." : "Fill from Titan"}</button>
      </div>
      <FormError message={fill.error} />
      {filled ? <p role="status" className="text-xs text-[var(--ink-2)]">{filled}</p> : null}
      {entry.questions.map((q) => (
        <div key={q.key} className="space-y-1">
          <TextArea label={q.required ? `${q.label} (required)` : q.label} required={q.required} maxLength={8000} value={value.answers[q.key] ?? ""} onChange={(e) => answer(q.key, () => e.target.value)} />
          <Dictate question={q.label} onText={(said) => answer(q.key, (now) => `${now}${now && !/\s$/.test(now) ? " " : ""}${said}`.slice(0, 8000))} />
        </div>
      ))}
      <fieldset>
        <legend className="mb-1 text-xs font-medium text-[var(--ink-2)]">Overall status (required to submit)</legend>
        <div className="flex flex-wrap gap-3">
          {(Object.keys(statusLabels) as Status[]).map((s) => (
            <label key={s} className="flex items-center gap-2 text-sm">
              <input type="radio" name="status" required checked={value.status === s} onChange={() => change((now) => ({ ...now, status: s }))} />
              {statusLabels[s]}
            </label>
          ))}
        </div>
      </fieldset>
      <FormError message={error} />
      <div className="flex flex-wrap gap-2">
        <button type="submit" className="btn btn-primary" disabled={busy}>Submit</button>
        <button type="button" className="btn" disabled={busy} onClick={() => send(false)}>Save draft</button>
      </div>
      <p className="text-xs text-[var(--ink-3)]">A submitted update cannot be changed. Drafts are not shown to anyone else.</p>
    </form>
  );
}
