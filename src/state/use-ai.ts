"use client";

import { localDate } from "@/lib/date";
import { useCallback, useEffect, useMemo, useState } from "react";
import { buildAiContext } from "@/lib/ai-context";
import { useDemoStore } from "@/state/demo-store";

interface ServerStatus {
  serverConfigured: boolean;
  model: string | null;
  host: string | null;
  locked: boolean;
}

let statusCache: Promise<ServerStatus> | null = null;

function fetchStatus(): Promise<ServerStatus> {
  statusCache ??= fetch("/api/ai")
    .then((r) => r.json() as Promise<ServerStatus>)
    .catch(() => ({ serverConfigured: false, model: null, host: null, locked: false }));
  return statusCache;
}

export function resetAiStatusCache() {
  statusCache = null;
}

export type AiResult<T> = ({ ok: true } & T) | { ok: false; error: string; configured?: boolean };

/** Client access to the provider-agnostic AI route, always sending the live workspace snapshot. */
export function useAi() {
  const { data, rankedSignals, health, settings } = useDemoStore();
  const [status, setStatus] = useState<ServerStatus | null>(null);

  useEffect(() => {
    let alive = true;
    fetchStatus().then((s) => alive && setStatus(s));
    return () => {
      alive = false;
    };
  }, []);

  const clientConfigured = Boolean(settings.ai.baseUrl) && !status?.locked;
  const enabled = clientConfigured || Boolean(status?.serverConfigured);
  const label = clientConfigured
    ? `${settings.ai.model || "default model"} · ${safeHost(settings.ai.baseUrl)}`
    : status?.serverConfigured
      ? `${status.model} · ${status.host}`
      : "Local engine";

  const context = useMemo(() => buildAiContext(data, rankedSignals, health, settings.userName), [data, rankedSignals, health, settings.userName]);

  const call = useCallback(
    async <T,>(payload: Record<string, unknown>): Promise<AiResult<T>> => {
      try {
        const response = await fetch("/api/ai", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...payload, config: clientConfigured ? settings.ai : undefined }),
        });
        const json = (await response.json()) as { ok: boolean; error?: string; configured?: boolean } & T;
        if (!json.ok) return { ok: false, error: json.error ?? "AI request failed", configured: json.configured };
        return json as { ok: true } & T;
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : "Network error" };
      }
    },
    [clientConfigured, settings.ai],
  );

  return {
    enabled,
    label,
    status,
    context,
    test: () => call<{ text: string; model: string }>({ task: "test" }),
    brief: () => call<{ text: string }>({ task: "brief", context }),
    ask: (question: string, localAnswer?: string, history?: Array<{ role: "user" | "assistant"; content: string }>) =>
      call<{ answer: string; nextAction: string; followUps: string[] }>({ task: "ask", question, localAnswer, history, context }),
    capture: (text: string, peopleNames: string[], departments: string[]) =>
      call<{ item: Record<string, string> | null }>({ task: "capture", text, people: peopleNames, departments, today: localDate() }),
  };
}

function safeHost(url: string) {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}
