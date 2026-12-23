"use client";

import { FormEvent, Suspense, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowUp, ChevronDown, Loader2, Plus, Sparkles, Trash2 } from "lucide-react";
import { AskShared } from "@/components/intelligence/AskShared";
import { PageHeader } from "@/components/ui/PageHeader";
import { useToast } from "@/components/ui/Toast";
import { TitanAnswer } from "@/data/types";
import { answerExecutiveQuestion } from "@/lib/local-qa";
import { daysFromNow } from "@/lib/date";
import { cn } from "@/lib/utils";
import { useDemoStore } from "@/state/demo-store";
import { useAi } from "@/state/use-ai";

type Message = { role: "user"; text: string } | { role: "assistant"; text: string; answer: TitanAnswer; aiError?: string };

export default function AskTitanPage() {
  const { shared } = useDemoStore();
  return (
    <Suspense fallback={null}>
      {shared ? <AskShared shared={shared} /> : <AskTitan />}
    </Suspense>
  );
}

function AskTitan() {
  const { pushToast } = useToast();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { data, rankedSignals, storyPack, settings, createAction, removeRecord } = useDemoStore();
  const ai = useAi();
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const askedFromUrl = useRef(false);

  const suggestions = [
    "What should I focus on first today?",
    storyPack.leadStory ? `How do we fix "${storyPack.leadStory.title}"?` : "What are the top risks today?",
    "What changed this week?",
    "Which deals are past their close date?",
    "Where are costs above budget?",
    `What is ${data.users[1]?.name.split(" ")[0] ?? "the COO"} working on?`,
    "What decisions are outstanding?",
    "Which sources have stale data?",
  ];

  async function ask(question: string) {
    const q = question.trim();
    if (!q || loading) return;
    setLoading(true);
    const history = messages.slice(-6).map((m) => ({ role: m.role, content: m.text }));
    setMessages((prev) => [...prev, { role: "user", text: q }]);
    const local = answerExecutiveQuestion(q, data, rankedSignals);

    let reply: Message = { role: "assistant", text: local.answer, answer: local };
    if (ai.enabled) {
      const result = await ai.ask(q, `${local.answer} ${local.factualSummary}`, history);
      if (result.ok && result.answer) {
        const answer: TitanAnswer = {
          ...local,
          answer: result.answer,
          narrativeSource: "AI Narrative",
          recommendedNextAction: result.nextAction || local.recommendedNextAction,
          followUps: result.followUps.length ? result.followUps : local.followUps,
        };
        reply = { role: "assistant", text: answer.answer, answer };
      } else if (!result.ok) {
        reply = { ...reply, aiError: result.error };
      }
    }
    setMessages((prev) => [...prev, reply]);
    setLoading(false);
  }

  // Questions sent from the command bar or a story arrive as ?q=
  useEffect(() => {
    const q = searchParams.get("q");
    if (q && !askedFromUrl.current) {
      askedFromUrl.current = true;
      router.replace("/ask-titan", { scroll: false });
      void ask(q);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, loading]);

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    const q = input;
    setInput("");
    void ask(q);
  }

  const makeAction = (answer: TitanAnswer) => {
    if (!answer.recommendedNextAction) return;
    const a = createAction({
      title: answer.recommendedNextAction,
      owner: settings.userName,
      department: "Executive Office",
      dueDate: daysFromNow(3),
      priority: "High",
      story: "From Ask Titan",
      status: "Open",
      impact: answer.factualSummary,
      comment: "",
    });
    pushToast("Added to your actions", { action: { label: "Undo", onClick: () => removeRecord("actions", a.id) } });
  };

  return (
    <div className="mx-auto flex max-w-4xl flex-col space-y-4">
      <PageHeader
        title="Ask Titan"
        description={ai.enabled ? `AI answers grounded in your live data · ${ai.label}` : "Instant answers from the local intelligence engine. Connect an AI model in Settings for richer answers."}
        actions={
          messages.length ? (
            <button className="btn" onClick={() => setMessages([])}>
              <Trash2 className="h-4 w-4" /> Clear
            </button>
          ) : null
        }
      />

      <section className="card flex min-h-[65vh] flex-col">
        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {messages.length === 0 ? (
            <div className="py-6 text-center">
              <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--accent-soft)]">
                <Sparkles className="h-6 w-6 text-[var(--accent)]" />
              </span>
              <h3 className="mt-3 text-lg font-semibold">What do you want to know?</h3>
              <p className="mt-1 text-sm text-[var(--ink-3)]">Ask about risks, people, deals, money or projects. Answers cite the records they come from.</p>
              <div className="mx-auto mt-5 grid max-w-2xl gap-2 sm:grid-cols-2">
                {suggestions.map((s) => (
                  <button key={s} onClick={() => void ask(s)} className="rounded-xl border border-[var(--line)] bg-[var(--surface-2)] px-3.5 py-2.5 text-left text-sm text-[var(--ink-2)] hover:border-[var(--accent)] hover:bg-[var(--accent-soft)]">
                    {s}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((m, idx) =>
              m.role === "user" ? (
                <div key={idx} className="flex justify-end">
                  <p className="max-w-xl rounded-2xl rounded-br-md bg-[var(--ink-1)] px-4 py-2.5 text-sm text-white">{m.text}</p>
                </div>
              ) : (
                <AnswerBubble key={idx} message={m} onFollowUp={(q) => void ask(q)} onMakeAction={() => makeAction(m.answer)} />
              ),
            )
          )}
          {loading ? (
            <div className="flex items-center gap-2 text-sm text-[var(--ink-3)]">
              <Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]" /> {ai.enabled ? "Titan is thinking..." : "Analysing..."}
            </div>
          ) : null}
          <div ref={endRef} />
        </div>
        <form onSubmit={onSubmit} className="border-t border-[var(--line)] p-3">
          <div className="flex items-center gap-2 rounded-xl border border-[var(--line-strong)] bg-white px-3 py-1.5 focus-within:border-[var(--accent)] focus-within:ring-4 focus-within:ring-[var(--accent-soft)]">
            <input
              aria-label="Ask Titan a question"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask anything about the business..."
              className="flex-1 bg-transparent py-1.5 text-[15px] outline-none"
              autoFocus
            />
            <button type="submit" disabled={loading || !input.trim()} aria-label="Send" className="btn btn-ai h-8 w-8 rounded-lg p-0">
              <ArrowUp className="h-4 w-4" />
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}

function AnswerBubble({
  message,
  onFollowUp,
  onMakeAction,
}: {
  message: Extract<Message, { role: "assistant" }>;
  onFollowUp: (q: string) => void;
  onMakeAction: () => void;
}) {
  const [showData, setShowData] = useState(false);
  const { answer } = message;
  const headers = Object.keys(answer.supportingRecords[0] ?? {});
  return (
    <div className="flex gap-3">
      <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--accent-soft)]">
        <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" />
      </span>
      <div className="min-w-0 flex-1 space-y-3">
        <p className="whitespace-pre-line text-[15px] leading-relaxed text-[var(--ink-1)]">{message.text}</p>
        {message.aiError ? <p className="text-xs text-[var(--warn-ink)]">AI unavailable ({message.aiError.slice(0, 100)}); answered by the local engine.</p> : null}

        {answer.recommendedNextAction ? (
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-[var(--line)] bg-[var(--surface-2)] px-3.5 py-2.5">
            <p className="min-w-0 flex-1 text-sm">
              <span className="font-semibold">Next step:</span> {answer.recommendedNextAction}
            </p>
            <button className="btn btn-sm" onClick={onMakeAction}>
              <Plus className="h-3.5 w-3.5" /> Make it an action
            </button>
          </div>
        ) : null}

        <div className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--ink-3)]">
          <span className={cn("chip", answer.narrativeSource === "AI Narrative" && "chip-ai")}>{answer.narrativeSource === "AI Narrative" ? "AI answer" : "Local engine"}</span>
          {answer.sources.map((s) => (
            <span key={s} className="chip">
              {s}
            </span>
          ))}
          {headers.length ? (
            <button className="inline-flex items-center gap-0.5 font-medium text-[var(--ink-2)] hover:text-[var(--ink-1)]" onClick={() => setShowData((v) => !v)}>
              {answer.supportingRecords.length} supporting records <ChevronDown className={cn("h-3.5 w-3.5 transition", showData && "rotate-180")} />
            </button>
          ) : null}
        </div>

        {showData && headers.length ? (
          <div className="overflow-x-auto rounded-xl border border-[var(--line)]">
            <table className="min-w-full text-left text-xs">
              <thead className="bg-[var(--surface-2)] text-[var(--ink-3)]">
                <tr>
                  {headers.map((h) => (
                    <th key={h} className="px-3 py-2 font-semibold">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {answer.supportingRecords.map((row, i) => (
                  <tr key={i} className="border-t border-[var(--line)]">
                    {headers.map((h) => (
                      <td key={h} className="px-3 py-2 text-[var(--ink-2)]">
                        {row[h]}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}

        {answer.followUps?.length ? (
          <div className="flex flex-wrap gap-1.5">
            {answer.followUps.map((f) => (
              <button key={f} onClick={() => onFollowUp(f)} className="rounded-full border border-[var(--line-strong)] px-3 py-1 text-xs text-[var(--ink-2)] hover:border-[var(--accent)] hover:text-[var(--accent-ink)]">
                {f}
              </button>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}
