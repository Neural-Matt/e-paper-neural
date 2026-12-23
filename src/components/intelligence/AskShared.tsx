"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { FormEvent, useEffect, useRef, useState } from "react";
import { FormError } from "@/components/account/AccountShell";
import { SelectField } from "@/components/admin/shared";
import { formatDay } from "@/components/commitments/shared";
import { PageHeader } from "@/components/ui/PageHeader";
import { useToast } from "@/components/ui/Toast";
import { Mode, modes } from "@/lib/ask-modes";
import { daysFromNow } from "@/lib/date";
import type { Answer } from "@/server/intelligence";
import { useDemoStore } from "@/state/demo-store";
import { api, WorkspacePayload } from "@/state/shared-sync";
import { useAi } from "@/state/use-ai";
import { InsightCard } from "./FactList";

const suggestions = ["What requires my immediate attention today?", "Which clients are at risk of non-renewal?", "Which invoices require escalation?", "Who has overdue critical commitments?", "Which reports have not been submitted?", "Which projects are likely to miss their deadlines?", "Which issues are past their deadline?", "Which messages need my response?"];
interface Turn { id: number; question: string; answer?: Answer; error?: string }

export function AskShared({ shared }: { shared: WorkspacePayload }) {
  const router = useRouter(), params = useSearchParams(), ai = useAi();
  const { settings, createAction, removeRecord } = useDemoStore();
  const { pushToast } = useToast();
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState("");
  const [mode, setMode] = useState<Mode>("chief");
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null), asked = useRef(false);
  const allowed = shared.member.permissions.capabilities.includes("ai.use");

  async function ask(text: string) {
    const question = text.trim();
    if (question.length < 3 || busy) return;
    const id = Date.now(), done = (part: Partial<Turn>) => setTurns((all) => all.map((t) => (t.id === id ? { ...t, ...part } : t)));
    setBusy(true);
    setInput("");
    setTurns((all) => [...all, { id, question }]);
    try {
      done({ answer: await api<Answer>("/api/v1/ask", "POST", { question, mode, history: turns.slice(-5).map((t) => t.question), config: settings.ai.baseUrl && !ai.status?.locked ? { baseUrl: settings.ai.baseUrl, model: settings.ai.model, apiKey: settings.ai.apiKey } : null }) });
    } catch (error) {
      done({ error: error instanceof Error ? error.message : "Titan could not answer." });
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    const q = params.get("q");
    if (!q || asked.current || !allowed) return;
    asked.current = true;
    router.replace("/ask-titan", { scroll: false });
    void ask(q);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);
  useEffect(() => { if (turns.length) end.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [turns]);

  const makeAction = (title: string, question: string) => {
    const a = createAction({ title: title.slice(0, 200), owner: shared.user.name, department: shared.members.find((m) => m.id === shared.member.id)?.department ?? "", dueDate: daysFromNow(3), priority: "High", story: "From Ask Titan", status: "Open", impact: `Suggested in answer to: ${question}`, comment: "" });
    pushToast("Added to your actions", { action: { label: "Undo", onClick: () => removeRecord("actions", a.id) } });
  };

  if (!allowed) return <div className="mx-auto max-w-2xl space-y-5"><PageHeader title="Ask Titan" /><p className="card card-pad text-sm">Your role does not include Ask Titan. An administrator can change this.</p></div>;
  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <PageHeader title="Ask Titan" description={ai.enabled ? `Answers use only records you can open. Worded by ${ai.label}, then checked.` : "Answers use only records you can open. No AI provider is connected, so fixed rules write them."} actions={turns.length ? <button type="button" className="btn" disabled={busy} onClick={() => setTurns([])}>Clear</button> : null} />
      <section className="card">
        <div className="min-h-[45vh] space-y-6 p-5" aria-live="polite">
          {turns.length ? turns.map((t) => (
            <article key={t.id} className="space-y-3">
              <p className="ml-auto w-fit max-w-xl break-words rounded-2xl rounded-br-md bg-[var(--ink-1)] px-4 py-2.5 text-sm text-white">{t.question}</p>
              {t.error ? <FormError message={t.error} /> : t.answer ? <Reply answer={t.answer} onAction={(step) => makeAction(step, t.question)} /> : <p className="text-sm text-[var(--ink-3)]">Reading your records...</p>}
            </article>
          )) : (
            <div className="space-y-4 py-4">
              <h3 className="text-center text-lg font-semibold">What do you want to know?</h3>
              <div className="mx-auto grid max-w-2xl gap-2 sm:grid-cols-2">{suggestions.map((s) => <button key={s} type="button" onClick={() => void ask(s)} className="rounded-xl border border-[var(--line)] bg-[var(--surface-2)] px-3.5 py-2.5 text-left text-sm text-[var(--ink-2)] hover:border-[var(--accent)]">{s}</button>)}</div>
            </div>
          )}
          <div ref={end} />
        </div>
        <form onSubmit={(e: FormEvent) => { e.preventDefault(); void ask(input); }} className="grid items-end gap-3 border-t border-[var(--line)] p-3 sm:grid-cols-[14rem_1fr_auto]">
          <SelectField label="Answer as" value={mode} onChange={(e) => setMode(e.target.value as Mode)}>{(Object.keys(modes) as Mode[]).map((m) => <option key={m} value={m}>{modes[m][0]}</option>)}</SelectField>
          <input aria-label="Ask Titan a question" className="input" value={input} maxLength={1000} onChange={(e) => setInput(e.target.value)} placeholder="Ask about your work, clients, money or documents" />
          <button type="submit" className="btn btn-primary" disabled={busy || input.trim().length < 3}>Ask</button>
        </form>
      </section>
    </div>
  );
}

function Reply({ answer: a, onAction }: { answer: Answer; onAction: (step: string) => void }) {
  return (
    <div className="space-y-3">
      <p className="whitespace-pre-line break-words text-[15px] leading-relaxed">{a.answer}</p>
      <p className="flex flex-wrap gap-1.5 text-xs"><span className={a.by === "ai" ? "chip chip-ai" : "chip"}>{a.by === "ai" ? "Worded by AI" : "Written by fixed rules"}</span><span className="chip">{a.period}</span></p>
      {a.insights.map((i) => <InsightCard key={i.id} insight={i} />)}
      {a.nextSteps.length ? (
        <div className="rounded-xl border border-[var(--line)] bg-[var(--surface-2)] p-3.5 text-sm">
          <h4 className="font-semibold">Suggested next steps</h4>
          <ul className="mt-1 space-y-2">{a.nextSteps.map((s) => <li key={s} className="flex flex-wrap items-center gap-2"><span className="min-w-0 flex-1 basis-60">{s}</span><button type="button" className="btn btn-sm" onClick={() => onAction(s)}>Make it an action</button></li>)}</ul>
        </div>
      ) : null}
      {a.sources.length ? (
        <details open={a.sources.length <= 5}>
          <summary className="cursor-pointer text-sm font-medium">Sources ({a.sources.length})</summary>
          <ol className="mt-2 space-y-2 text-sm">{a.sources.map((s) => <li key={s.n} className="flex gap-2"><span className="shrink-0 tabular-nums text-[var(--ink-3)]">[{s.n}]</span><span className="min-w-0"><Link href={s.link} className="break-words font-medium underline">{s.title}</Link> <span className="chip">{s.kind}</span><span className="block break-words text-xs text-[var(--ink-3)]">{s.detail.length > 300 ? `${s.detail.slice(0, 300)}...` : s.detail}{s.asOf ? ` Date: ${formatDay(s.asOf)}.` : ""}</span></span></li>)}</ol>
        </details>
      ) : null}
      <details className="text-xs text-[var(--ink-3)]">
        <summary className="cursor-pointer font-medium">What this answer rests on</summary>
        <p className="mt-1">{a.freshness}</p>
        <ul className="mt-1 list-disc space-y-0.5 pl-4">{a.assumptions.map((x) => <li key={x}>Assumption: {x}</li>)}{a.limitations.map((x) => <li key={x}>Limit: {x}</li>)}</ul>
      </details>
    </div>
  );
}
