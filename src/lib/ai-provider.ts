import { AiConfig } from "@/data/types";

/**
 * Provider-agnostic AI client. Any service exposing the OpenAI-compatible
 * `POST {baseUrl}/chat/completions` endpoint works: DeepSeek, Ollama (free, local),
 * Groq, OpenRouter, Together, LM Studio, vLLM, OpenAI, etc.
 *
 * Resolution order: browser-supplied config (Settings page) -> environment variables.
 * Set AI_LOCK_CONFIG=true on public deployments to ignore browser-supplied config.
 */

export interface ResolvedAiConfig {
  baseUrl: string;
  model: string;
  apiKey: string;
  source: "settings" | "env";
}

const DEFAULT_BASE_URL = "https://api.deepseek.com/v1";
const DEFAULT_MODEL = "deepseek-flash";

function envConfig(): ResolvedAiConfig | null {
  const apiKey = process.env.AI_API_KEY ?? process.env.TITAN_AI_API_KEY ?? "";
  const baseUrl = process.env.AI_BASE_URL ?? "";
  if (!apiKey && !baseUrl) return null;
  return {
    baseUrl: (baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, ""),
    model: process.env.AI_MODEL ?? process.env.TITAN_AI_MODEL ?? DEFAULT_MODEL,
    apiKey,
    source: "env",
  };
}

export function configLocked() {
  return process.env.AI_LOCK_CONFIG === "true";
}

export function resolveAiConfig(override?: Partial<AiConfig> | null): ResolvedAiConfig | null {
  if (!configLocked() && override?.baseUrl && /^https?:\/\//i.test(override.baseUrl)) {
    return {
      baseUrl: override.baseUrl.replace(/\/+$/, ""),
      model: override.model || DEFAULT_MODEL,
      apiKey: override.apiKey ?? "",
      source: "settings",
    };
  }
  return envConfig();
}

/** The provider answered, but its request or token allowance is used up for now. */
export class AiLimitError extends Error {
  constructor() {
    super("The AI allowance is used up for now. Wait a minute and try again, or tomorrow if it keeps happening.");
  }
}

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export async function chatCompletion(
  config: ResolvedAiConfig,
  messages: ChatMessage[],
  options: { temperature?: number; maxTokens?: number; timeoutMs?: number } = {},
): Promise<string> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (config.apiKey) headers.Authorization = `Bearer ${config.apiKey}`;

  // These models think before answering, and the thinking counts towards the limit.
  // Without extra room a short reply comes back empty.
  const thinks = /gpt-oss/i.test(config.model);
  const maxTokens = options.maxTokens ?? 700;

  const response = await fetch(`${config.baseUrl}/chat/completions`, {
    method: "POST",
    headers,
    // A redirect could lead from an allowed address to an internal one.
    redirect: "error",
    signal: AbortSignal.timeout(options.timeoutMs ?? 45000),
    body: JSON.stringify({
      model: config.model,
      temperature: options.temperature ?? 0.2,
      max_tokens: thinks ? maxTokens + 400 : maxTokens,
      ...(thinks ? { reasoning_effort: "low" } : {}),
      stream: false,
      messages,
    }),
  });

  // 413 is how Groq refuses a question larger than the whole per-minute allowance.
  if (response.status === 429 || response.status === 413) throw new AiLimitError();
  if (!response.ok) {
    const detail = (await response.text().catch(() => "")).slice(0, 300);
    throw new Error(`Provider returned ${response.status}${detail ? `: ${detail}` : ""}`);
  }

  const payload = (await response.json()) as { choices?: Array<{ message?: { content?: string } }> };
  const content = payload.choices?.[0]?.message?.content ?? "";
  // Reasoning models (e.g. DeepSeek-R1, Qwen) may include their chain of thought.
  const reply = content.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  if (!reply) throw new Error("The AI provider sent back an empty reply.");
  return reply;
}

/** Pull the first JSON object out of a model reply (models often wrap JSON in prose or code fences). */
export function extractJson<T>(text: string): T | null {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1)) as T;
  } catch {
    return null;
  }
}
