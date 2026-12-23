"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, X } from "lucide-react";
import { Field, FormError, useSubmit } from "@/components/account/AccountShell";
import { TextArea } from "@/components/issues/shared";
import { useToast } from "@/components/ui/Toast";
import { api, RequestError, WorkspacePayload } from "@/state/shared-sync";
import { AgendaItem, MeetingDetail, newItemId } from "./model";

interface Draft { agenda: AgendaItem[]; notes: string; transcript: string }
interface Suggestion { title: string; link: string; why: string }

/** Asks before leaving while something typed has not been saved. */
function useLeaveWarning(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const unload = (e: BeforeUnloadEvent) => e.preventDefault();
    const click = (e: MouseEvent) => {
      const link = (e.target as Element).closest?.("a[href]");
      if (!link || link.getAttribute("target") === "_blank" || link.hasAttribute("download") || link.getAttribute("href")?.startsWith("#")) return;
      if (!window.confirm("You have unsaved notes. Leave without saving?")) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener("beforeunload", unload);
    document.addEventListener("click", click, true);
    return () => {
      window.removeEventListener("beforeunload", unload);
      document.removeEventListener("click", click, true);
    };
  }, [dirty]);
}

export function AgendaNotes({ detail, started, shared, reload }: { detail: MeetingDetail; started: boolean; shared: WorkspacePayload; reload: () => Promise<void> }) {
  const { meeting: m, people, can } = detail;
  const saved: Draft = { agenda: m.agenda, notes: m.notes, transcript: m.transcript };
  const base = JSON.stringify(saved);
  // What has been typed, with the saved text it started from.
  const [edit, setEdit] = useState<{ base: string; version: number; value: Draft } | null>(null);
  const [early, setEarly] = useState(false);
  const [suggestions, setSuggestions] = useState<Suggestion[] | null>(null);
  const [chosen, setChosen] = useState<string[]>([]);
  const { busy, error, run } = useSubmit();
  const { pushToast } = useToast();
  const value = edit?.value ?? saved;
  const dirty = edit !== null && JSON.stringify(edit.value) !== base;
  const moved = dirty && edit.base !== base;
  useLeaveWarning(dirty);

  const open = m.status !== "cancelled" && m.minutes_status === "draft";
  const editable = can.organise && open;
  const taking = m.status === "held" || started || early;
  const without = people.filter((p) => !p.transcriptConsent && !["declined", "apologies", "absent"].includes(p.attendance));
  const set = (patch: Partial<Draft>) => setEdit((e) => ({ base: e?.base ?? base, version: e?.version ?? m.version, value: { ...(e?.value ?? saved), ...patch } }));
  const setItem = (i: number, patch: Partial<AgendaItem>) => set({ agenda: value.agenda.map((a, at) => (at === i ? { ...a, ...patch } : a)) });
  const move = (from: number, to: number) => {
    const next = [...value.agenda];
    next.splice(to, 0, ...next.splice(from, 1));
    set({ agenda: next });
  };

  const save = (draft: Draft) => {
    if (busy) return;
    void run(async () => {
      const agenda = draft.agenda.filter((a) => a.title.trim());
      // If nobody else has changed the text, a newer version number (from other activity) is safe to use.
      const version = edit && edit.base !== base ? edit.version : m.version;
      try {
        if (taking) await api("/api/v1/meetings", "PATCH", { action: "notes", id: m.id, version, notes: draft.notes, agenda, transcript: draft.transcript });
        else
          await api("/api/v1/meetings", "POST", {
            id: m.id, version, agenda, title: m.title, kind: m.kind, startsAt: new Date(m.starts_at).toISOString(), minutes: m.minutes, place: m.place, repeat: m.repeat, approverId: m.approver_id, people: people.map((p) => p.id),
          });
      } catch (caught) {
        // What was typed stays on screen; only the saved copy underneath is refreshed.
        if (caught instanceof RequestError && caught.status === 409) await reload();
        throw caught;
      }
      await reload();
      setEdit(null);
      pushToast("Saved");
    });
  };

  const suggest = () => {
    if (busy) return;
    void run(async () => {
      const { items } = await api<{ items: Suggestion[] }>(`/api/v1/meetings?id=${encodeURIComponent(m.id)}&agenda=1`);
      setSuggestions(items);
      setChosen([]);
    });
  };
  const addChosen = () => {
    const agenda = [...value.agenda, ...(suggestions ?? []).filter((s) => chosen.includes(s.title)).map((s) => ({ id: newItemId(), title: s.title.slice(0, 300), notes: "", link: s.link }))];
    setSuggestions(null);
    set({ agenda });
    save({ ...value, agenda });
  };

  return (
    <section className="card card-pad space-y-3 [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="mr-auto text-sm font-semibold">{taking ? "Agenda and notes" : "Agenda"}</h3>
        {editable && m.status === "scheduled" ? <button type="button" className="btn btn-sm no-print" disabled={busy} onClick={suggest}>Suggest agenda</button> : null}
        {editable && !taking ? <button type="button" className="btn btn-sm no-print" onClick={() => setEarly(true)}>Take notes now</button> : null}
      </div>

      {suggestions ? (
        <fieldset className="no-print space-y-2 rounded-xl bg-[var(--surface-2)] p-3">
          <legend className="sr-only">Suggested agenda items</legend>
          {suggestions.map((s) => (
            <div key={s.title} className="flex items-start gap-2 text-sm">
              <label className="flex min-w-0 flex-1 items-start gap-2">
                <input type="checkbox" className="mt-1" checked={chosen.includes(s.title)} onChange={(e) => setChosen(e.target.checked ? [...chosen, s.title] : chosen.filter((t) => t !== s.title))} />
                <span className="min-w-0">{s.title}<span className="block text-xs text-[var(--ink-3)]">{s.why}</span></span>
              </label>
              {s.link ? <Link href={s.link} target="_blank" className="text-xs text-[var(--accent-ink)] underline">Source</Link> : null}
            </div>
          ))}
          {!suggestions.length ? <p className="text-sm text-[var(--ink-3)]">Nothing to suggest.</p> : null}
          <div className="flex gap-2">
            {suggestions.length ? <button type="button" className="btn btn-sm btn-primary" disabled={busy || !chosen.length} onClick={addChosen}>Add chosen</button> : null}
            <button type="button" className="btn btn-sm" onClick={() => setSuggestions(null)}>Close</button>
          </div>
        </fieldset>
      ) : null}

      <ol className="space-y-3">
        {value.agenda.map((a, i) => (
          <li key={a.id} className="space-y-2 rounded-xl border border-[var(--line)] p-3">
            {editable ? (
              <div className="no-print flex items-end gap-1">
                <div className="min-w-0 flex-1"><Field label={`Item ${i + 1}`} maxLength={300} value={a.title} onChange={(e) => setItem(i, { title: e.target.value })} /></div>
                <button type="button" className="btn btn-ghost p-2" aria-label={`Move item ${i + 1} up`} disabled={i === 0} onClick={() => move(i, i - 1)}><ArrowUp className="h-4 w-4" aria-hidden /></button>
                <button type="button" className="btn btn-ghost p-2" aria-label={`Move item ${i + 1} down`} disabled={i === value.agenda.length - 1} onClick={() => move(i, i + 1)}><ArrowDown className="h-4 w-4" aria-hidden /></button>
                <button type="button" className="btn btn-ghost p-2" aria-label={`Remove item ${i + 1}`} onClick={() => set({ agenda: value.agenda.filter((_, at) => at !== i) })}><X className="h-4 w-4" aria-hidden /></button>
              </div>
            ) : null}
            <p className={editable ? "print-only text-sm font-medium" : "text-sm font-medium"}>{i + 1}. {a.title}</p>
            {a.link ? <Link href={a.link} className="no-print text-xs text-[var(--accent-ink)] underline">Source</Link> : null}
            {editable && taking ? <div className="no-print"><TextArea label={`Notes on item ${i + 1}`} rows={2} maxLength={4000} value={a.notes} onChange={(e) => setItem(i, { notes: e.target.value })} /></div> : null}
            {a.notes ? <p className={`whitespace-pre-wrap text-sm text-[var(--ink-2)] ${editable && taking ? "print-only" : ""}`}>{a.notes}</p> : null}
          </li>
        ))}
      </ol>
      {!value.agenda.length ? <p className="text-sm text-[var(--ink-3)]">No agenda yet.</p> : null}
      {editable && value.agenda.length < 100 ? <button type="button" className="btn btn-sm no-print" onClick={() => set({ agenda: [...value.agenda, { id: newItemId(), title: "", notes: "", link: "" }] })}>Add item</button> : null}

      {editable && taking && m.status === "scheduled" && !m.approver_id ? (
        <p className="no-print rounded-lg bg-[var(--warn-soft)] px-3 py-2 text-sm text-[var(--warn-ink)]">No one is set to approve the minutes. You can choose someone when you send them.</p>
      ) : null}
      {editable && taking ? (
        <div className="no-print space-y-3">
          <TextArea label="General notes" rows={6} maxLength={100000} value={value.notes} onChange={(e) => set({ notes: e.target.value })} />
          <TextArea
            label="Transcript (paste in)" rows={4} maxLength={500000} value={value.transcript} readOnly={without.length > 0 && !value.transcript}
            hint={without.length ? `Cannot be saved until everyone taking part agrees. Still to agree: ${without.map((p) => p.name).join(", ")}.` : "Everyone taking part has agreed."}
            onChange={(e) => set({ transcript: e.target.value })}
          />
        </div>
      ) : null}
      {value.notes ? <div className={editable && taking ? "print-only" : ""}><h4 className="text-xs font-semibold text-[var(--ink-2)]">Notes</h4><p className="whitespace-pre-wrap text-sm">{value.notes}</p></div> : null}
      {value.transcript && !(editable && taking) ? <details><summary className="cursor-pointer text-sm font-medium">Transcript</summary><p className="whitespace-pre-wrap text-sm">{value.transcript}</p></details> : null}

      {moved ? (
        <div role="alert" className="no-print space-y-2 rounded-lg bg-[var(--warn-soft)] px-3 py-2 text-sm text-[var(--warn-ink)]">
          <p>The saved version changed while you were typing. Your text is still on screen.</p>
          <details>
            <summary className="cursor-pointer">Show the saved version</summary>
            <p className="whitespace-pre-wrap">{[...m.agenda.map((a, i) => `${i + 1}. ${a.title}${a.notes ? `\n${a.notes}` : ""}`), m.notes].filter(Boolean).join("\n") || "Empty."}</p>
          </details>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-sm" onClick={() => setEdit({ ...edit, base, version: m.version })}>Keep mine, then save over it</button>
            <button type="button" className="btn btn-sm" onClick={() => { if (window.confirm("Discard what you typed?")) setEdit(null); }}>Use the saved version</button>
          </div>
        </div>
      ) : null}
      <FormError message={error} />
      {dirty ? (
        <div className="no-print flex flex-wrap items-center gap-2">
          {editable ? <button type="button" className="btn btn-primary" disabled={busy} onClick={() => save(value)}>Save</button> : <span className="text-sm text-[var(--critical-ink)]">This can no longer be changed. Copy anything you need.</span>}
          <span role="status" className="text-sm text-[var(--ink-3)]">Not yet saved.</span>
          <button type="button" className="btn btn-sm" disabled={busy} onClick={() => { if (window.confirm("Discard what you typed?")) setEdit(null); }}>Discard</button>
        </div>
      ) : null}
      {!can.organise ? <p className="no-print text-xs text-[var(--ink-3)]">The organiser writes the agenda and notes. {shared.members.find((p) => p.id === m.organiser_id)?.name ?? ""}</p> : null}
    </section>
  );
}
