"use client";

import { localDate } from "@/lib/date";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Command, Loader2, RefreshCw, Sparkles } from "lucide-react";
import { buildLocalBrief, greeting } from "@/lib/local-brief";
import { useActOnSignal } from "@/components/experience/SignalDrawer";
import { useDemoStore } from "@/state/demo-store";
import { useAi } from "@/state/use-ai";
import { useUiPreferences } from "@/state/ui-preferences";

const CACHE_KEY = "titan-ai-brief-v1";

interface CachedBrief {
  day: string;
  text: string;
  model: string;
}

function readCache(): CachedBrief | null {
  try {
    const cached = JSON.parse(window.localStorage.getItem(CACHE_KEY) ?? "null") as CachedBrief | null;
    return cached && cached.day === localDate() ? cached : null;
  } catch {
    return null;
  }
}

/** Morning brief: AI-written once per day when a provider is connected, otherwise written by the local engine. */
export function AiBriefCard() {
  const { data, storyPack, rankedSignals, health, reviewedSignalIds, settings } = useDemoStore();
  const ai = useAi();
  const act = useActOnSignal();
  const { openPalette } = useUiPreferences();
  const [aiBrief, setAiBrief] = useState<CachedBrief | null>(() => (typeof window === "undefined" ? null : readCache()));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const local = useMemo(() => buildLocalBrief(data, rankedSignals, health, reviewedSignalIds), [data, rankedSignals, health, reviewedSignalIds]);

  const generate = useCallback(async () => {
    setLoading(true);
    setError("");
    const result = await ai.brief();
    setLoading(false);
    if (result.ok && result.text) {
      const fresh = { day: localDate(), text: result.text, model: ai.label };
      window.localStorage.setItem(CACHE_KEY, JSON.stringify(fresh));
      setAiBrief(fresh);
    } else if (!result.ok) {
      setError(result.error);
    }
  }, [ai]);

  // Zero-click: write today's AI brief automatically the first time the page opens each day.
  // Only re-run when AI availability changes; generate() syncs with the external AI service.
  /* eslint-disable react-hooks/set-state-in-effect, react-hooks/exhaustive-deps */
  useEffect(() => {
    if (ai.enabled && !aiBrief && !loading && !error) void generate();
  }, [ai.enabled]);
  /* eslint-enable react-hooks/set-state-in-effect, react-hooks/exhaustive-deps */

  const aiLines = aiBrief?.text.split("\n").map((l) => l.trim()).filter(Boolean) ?? [];
  const aiParagraphs = aiLines.filter((l) => !/^[-•*]|^\d+[.)]/.test(l));
  const aiBullets = aiLines.filter((l) => /^[-•*]|^\d+[.)]/.test(l)).map((l) => l.replace(/^[-•*]\s*|^\d+[.)]\s*/, ""));

  return (
    <article className="card ai-glow card-pad flex flex-col">
      <div className="flex flex-wrap items-center gap-2">
        <span className="chip chip-ai">
          <Sparkles className="h-3 w-3" />
          {aiBrief ? "AI brief" : "Morning brief"}
        </span>
        <span className="text-xs text-[var(--ink-3)]">{aiBrief ? `Written by ${aiBrief.model}` : ai.enabled ? "Connecting to AI..." : "Local intelligence engine"}</span>
        <div className="ml-auto flex gap-1">
          {ai.enabled ? (
            <button className="btn btn-ghost btn-sm" onClick={() => void generate()} disabled={loading} title="Rewrite with latest data">
              {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
              {loading ? "Writing..." : "Rewrite"}
            </button>
          ) : (
            <Link href="/settings#ai" className="btn btn-ghost btn-sm">
              <Sparkles className="h-3.5 w-3.5" /> Connect AI
            </Link>
          )}
        </div>
      </div>

      <h2 className="mt-3 font-serif text-[2rem] leading-tight text-[var(--ink-1)]">{greeting(settings.userName)}</h2>

      <div className="mt-3 space-y-2 text-[15px] leading-relaxed text-[var(--ink-2)]">
        {aiBrief ? aiParagraphs.map((p) => <p key={p}>{p}</p>) : (
          <>
            <p>{local.headline}</p>
            <p>{local.risk}</p>
          </>
        )}
      </div>
      {error ? <p className="mt-2 text-xs text-[var(--critical-ink)]">AI unavailable ({error.slice(0, 120)}). Showing the local brief.</p> : null}

      <div className="mt-4">
        <p className="kicker mb-2">Do these today</p>
        <ol className="space-y-1.5">
          {(aiBrief && aiBullets.length ? aiBullets.map((text) => ({ text, signal: undefined })) : local.priorities).map((item, idx) => (
            <li key={item.text} className="flex items-start gap-3 rounded-xl border border-[var(--line)] bg-white/70 px-3 py-2">
              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--ink-1)] text-[11px] font-semibold text-white">{idx + 1}</span>
              <span className="flex-1 text-sm text-[var(--ink-1)]">{item.text}</span>
              {item.signal ? (
                <button className="btn btn-sm shrink-0" onClick={() => act(item.signal!)} title="Create an owned action with a due date">
                  Assign
                </button>
              ) : null}
            </li>
          ))}
          {!aiBrief && local.priorities.length === 0 ? <li className="text-sm text-[var(--ink-3)]">Everything has been reviewed. Nice work.</li> : null}
        </ol>
      </div>

      <button
        onClick={() => openPalette()}
        className="no-print mt-4 flex items-center gap-2 rounded-xl border border-dashed border-[var(--line-strong)] bg-white/60 px-3 py-2.5 text-left text-sm text-[var(--ink-3)] hover:border-[var(--accent)] hover:text-[var(--ink-2)]"
      >
        <Sparkles className="h-4 w-4 text-[var(--accent)]" />
        <span className="flex-1">Capture a task, log a decision, update a number, or ask a question</span>
        <kbd className="hidden items-center gap-0.5 rounded border border-[var(--line)] px-1.5 text-[10px] sm:inline-flex">
          <Command className="h-3 w-3" />K
        </kbd>
      </button>
      <p className="sr-only">{storyPack.topFiveStories.length} top stories</p>
    </article>
  );
}
