"use client";

import { FormEvent, useState } from "react";
import { Bot, Send, Sparkles, Trash2, User } from "lucide-react";
import { askTitanQuestions } from "@/data/demo-data";
import { PageHeader } from "@/components/ui/PageHeader";
import { ConfidenceBadge } from "@/components/ui/ConfidenceBadge";
import { SourceCitation } from "@/components/ui/SourceCitation";
import { useToast } from "@/components/ui/Toast";
import { useDemoStore } from "@/state/demo-store";
import { answerExecutiveQuestion } from "@/lib/local-qa";
import { TitanAnswer } from "@/data/types";

type Message = {
  role: "user" | "assistant";
  text: string;
  answer?: TitanAnswer;
};

export default function AskTitanPage() {
  const { pushToast } = useToast();
  const { data, rankedSignals } = useDemoStore();
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);

  async function ask(question: string) {
    setLoading(true);
    const local = answerExecutiveQuestion(question, data, rankedSignals);

    try {
      const response = await fetch("/api/executive-explainer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question }),
      });

      if (response.ok) {
        const payload = (await response.json()) as { answer?: TitanAnswer };
        const answer = payload.answer ?? local;
        setMessages((prev) => [...prev, { role: "user", text: question }, { role: "assistant", text: answer.answer, answer }]);
      } else {
        setMessages((prev) => [...prev, { role: "user", text: question }, { role: "assistant", text: local.answer, answer: local }]);
      }
    } catch {
      setMessages((prev) => [...prev, { role: "user", text: question }, { role: "assistant", text: local.answer, answer: local }]);
    } finally {
      setLoading(false);
    }
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!input.trim()) return;
    ask(input.trim());
    setInput("");
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Ask Titan"
        description="Enterprise AI assistant grounded in deterministic executive signal analysis."
        actions={
          <button
            onClick={() => {
              setMessages([]);
              pushToast("Conversation cleared");
            }}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
          >
            <Trash2 className="mr-1 inline h-4 w-4" /> Clear conversation
          </button>
        }
      />

      <div className="inline-flex items-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-900">
        <Sparkles className="h-3.5 w-3.5" /> Demo Intelligence Engine
      </div>

      <section className="grid gap-4 lg:grid-cols-4">
        <article className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm lg:col-span-1">
          <h2 className="font-serif text-xl text-slate-900">Suggested Questions</h2>
          <div className="mt-3 space-y-2">
            {askTitanQuestions.map((question) => (
              <button
                key={question}
                onClick={() => ask(question)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-100"
              >
                {question}
              </button>
            ))}
          </div>
        </article>

        <article className="flex min-h-[60vh] flex-col rounded-2xl border border-slate-200 bg-white shadow-sm lg:col-span-3">
          <div className="flex-1 space-y-4 overflow-y-auto p-4">
            {messages.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-6 text-sm text-slate-600">
                Ask Titan about overdue work, blocked work, projects, KPIs, financial exceptions, decisions, risks, wins, or stale data.
              </div>
            ) : (
              messages.map((message, idx) => (
                <div key={idx} className={message.role === "user" ? "ml-auto max-w-2xl" : "mr-auto max-w-2xl"}>
                  <div
                    className={
                      message.role === "user"
                        ? "rounded-2xl bg-[#1e2a44] p-4 text-white"
                        : "rounded-2xl border border-slate-200 bg-[#fcfbf7] p-4 text-slate-800"
                    }
                  >
                    <div className="mb-2 flex items-center gap-2 text-xs uppercase tracking-[0.12em] opacity-80">
                      {message.role === "user" ? <User className="h-3.5 w-3.5" /> : <Bot className="h-3.5 w-3.5" />}
                      {message.role}
                    </div>
                    <p className="text-sm leading-6">{message.text}</p>
                    {message.role === "assistant" && message.answer ? (
                      <div className="mt-4 space-y-3">
                        <ConfidenceBadge confidence={message.answer.confidenceScore} />
                        <SourceCitation sources={message.answer.sources} />
                        <div className="grid gap-2 sm:grid-cols-2">
                          <div className="rounded-lg border border-slate-200 bg-white p-2 text-slate-800">
                            <p className="text-xs uppercase tracking-wide text-slate-500">Relevant Number</p>
                            <p className="text-sm font-semibold">{message.answer.relevantNumber}</p>
                          </div>
                          <div className="rounded-lg border border-slate-200 bg-white p-2 text-slate-800">
                            <p className="text-xs uppercase tracking-wide text-slate-500">Narrative Source</p>
                            <p className="text-sm font-semibold">{message.answer.narrativeSource}</p>
                          </div>
                        </div>
                        {message.answer.recommendedNextAction ? (
                          <div className="rounded-lg border border-amber-200 bg-amber-50 p-2 text-xs text-amber-900">
                            Recommended next action: {message.answer.recommendedNextAction}
                          </div>
                        ) : null}
                        <div className="overflow-x-auto rounded-xl border border-slate-200">
                          <table className="min-w-full text-left text-xs">
                            <thead className="bg-slate-100 text-slate-600">
                              <tr>
                                {Object.keys(message.answer.supportingRecords[0] ?? {}).map((header) => (
                                  <th key={header} className="px-3 py-2 font-semibold">
                                    {header}
                                  </th>
                                ))}
                              </tr>
                            </thead>
                            <tbody>
                              {message.answer.supportingRecords.map((row, rowIdx) => (
                                <tr key={rowIdx} className="border-t border-slate-100">
                                  {Object.keys(row).map((key) => (
                                    <td key={key} className="px-3 py-2 text-slate-700">
                                      {row[key]}
                                    </td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    ) : null}
                  </div>
                </div>
              ))
            )}
          </div>
          <form onSubmit={onSubmit} className="border-t border-slate-200 p-4">
            <div className="flex gap-2">
              <input
                aria-label="Ask Titan question"
                value={input}
                onChange={(event) => setInput(event.target.value)}
                placeholder="Type your executive question"
                className="flex-1 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm outline-none focus:border-slate-500"
              />
              <button type="submit" disabled={loading} className="rounded-xl bg-[#1e2a44] px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">
                <Send className="mr-1 inline h-4 w-4" /> {loading ? "Thinking..." : "Send"}
              </button>
            </div>
          </form>
        </article>
      </section>
    </div>
  );
}
