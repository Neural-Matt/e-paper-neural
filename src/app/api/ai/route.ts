import { NextResponse } from "next/server";
import { AiConfig } from "@/data/types";
import { errorResponse } from "@/server/http";
import { assertPublicUrl, guard } from "@/server/route-guard";
import { chatCompletion, configLocked, extractJson, resolveAiConfig } from "@/lib/ai-provider";

type Task = "test" | "brief" | "ask" | "capture";

interface Body {
  task?: Task;
  config?: Partial<AiConfig>;
  context?: string;
  question?: string;
  localAnswer?: string;
  text?: string;
  today?: string;
  people?: string[];
  departments?: string[];
  history?: Array<{ role: "user" | "assistant"; content: string }>;
}

const PERSONA =
  "You are Titan, an AI chief of staff for a company executive. You are precise, brief and practical. " +
  "Use ONLY the facts in the provided JSON snapshot. Never invent numbers, names or sources. Money is in Zambian Kwacha, written like K1.4M.";

/** Reports whether AI is available from server configuration (no secrets returned). */
export async function GET(request: Request) {
  let env: ReturnType<typeof resolveAiConfig>;
  try {
    env = (await guard(request, "ai")).serverKeys ? resolveAiConfig(null) : null;
  } catch (error) {
    return errorResponse(error);
  }
  return NextResponse.json({
    serverConfigured: Boolean(env),
    model: env?.model ?? null,
    host: env ? new URL(env.baseUrl).host : null,
    locked: configLocked(),
  });
}

export async function POST(request: Request) {
  let body: Body;
  try {
    body = (await request.json()) as Body;
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON body." }, { status: 400 });
  }

  let config: ReturnType<typeof resolveAiConfig>;
  try {
    const { serverKeys } = await guard(request, "ai");
    config = resolveAiConfig(body.config);
    if (config?.source === "env" && !serverKeys) config = null;
    if (config?.source === "settings") await assertPublicUrl(config.baseUrl);
  } catch (error) {
    return errorResponse(error);
  }
  if (!config) {
    return NextResponse.json({ ok: false, configured: false, error: "No AI provider configured." });
  }

  try {
    switch (body.task) {
      case "test": {
        const reply = await chatCompletion(config, [{ role: "user", content: "Reply with the single word: ready" }], { maxTokens: 20, timeoutMs: 20000 });
        return NextResponse.json({ ok: true, configured: true, text: reply, model: config.model, source: config.source });
      }

      case "brief": {
        const text = await chatCompletion(
          config,
          [
            { role: "system", content: PERSONA },
            {
              role: "user",
              content:
                `Snapshot: ${body.context}\n\nWrite this morning's executive brief for the reader. Format exactly:\n` +
                "Line 1: one sentence headline on overall position (no label).\n" +
                "Line 2: one sentence on the single biggest risk and its money or schedule impact.\n" +
                "Then 3 lines starting with '- ' : the three most valuable things to do today, each an imperative naming the owner.\n" +
                "Under 110 words. No markdown headings, no bold.",
            },
          ],
          { maxTokens: 400 },
        );
        return NextResponse.json({ ok: true, configured: true, text });
      }

      case "ask": {
        if (!body.question?.trim()) return NextResponse.json({ ok: false, error: "Question is required." }, { status: 400 });
        const history = (body.history ?? []).slice(-6);
        const text = await chatCompletion(
          config,
          [
            { role: "system", content: `${PERSONA}\nSnapshot: ${body.context}` },
            ...history,
            {
              role: "user",
              content:
                `Question: ${body.question}\n` +
                (body.localAnswer ? `Rule-engine finding (verified): ${body.localAnswer}\n` : "") +
                'Respond as JSON only: {"answer": "<= 120 words, direct, cite the specific records and numbers>", ' +
                '"nextAction": "<one concrete action with owner, or empty>", "followUps": ["<3 short follow-up questions>"]}',
            },
          ],
          { maxTokens: 600 },
        );
        const parsed = extractJson<{ answer?: string; nextAction?: string; followUps?: string[] }>(text);
        return NextResponse.json({
          ok: true,
          configured: true,
          answer: parsed?.answer ?? text,
          nextAction: parsed?.nextAction ?? "",
          followUps: Array.isArray(parsed?.followUps) ? parsed!.followUps.slice(0, 3) : [],
        });
      }

      case "capture": {
        if (!body.text?.trim()) return NextResponse.json({ ok: false, error: "Text is required." }, { status: 400 });
        const today = /^\d{4}-\d{2}-\d{2}$/.test(body.today ?? "") ? body.today! : new Date().toISOString().slice(0, 10);
        const text = await chatCompletion(
          config,
          [
            {
              role: "system",
              content:
                "Extract a structured work item from an executive's note. Respond with JSON only: " +
                '{"kind":"action"|"decision","title":"<imperative, max 12 words, no owner or date in it>","owner":"<exact name from People or empty>",' +
                '"department":"<exact name from Departments or empty>","dueDate":"YYYY-MM-DD or empty","priority":"Low"|"Medium"|"High"|"Critical","impact":"<short business impact or empty>"}',
            },
            {
              role: "user",
              content: `Today is ${today} (${new Date(`${today}T12:00:00`).toLocaleDateString("en-GB", { weekday: "long" })}).\nPeople: ${(body.people ?? []).join(", ")}\nDepartments: ${(body.departments ?? []).join(", ")}\nNote: ${body.text}`,
            },
          ],
          { maxTokens: 250, temperature: 0 },
        );
        return NextResponse.json({ ok: true, configured: true, item: extractJson(text) });
      }

      default:
        return NextResponse.json({ ok: false, error: "Unknown task." }, { status: 400 });
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "AI request failed.";
    return NextResponse.json({ ok: false, configured: true, error: message });
  }
}
