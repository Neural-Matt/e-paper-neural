import { TitanAnswer } from "@/data/types";

interface ExplainInput {
  question: string;
  factualSummary: string;
  relevantNumber: string;
  recommendedNextAction?: string;
}

export async function generateOptionalAiNarrative(input: ExplainInput): Promise<{ narrative: string; usedAi: boolean }> {
  const apiKey = process.env.TITAN_AI_API_KEY;
  const model = process.env.TITAN_AI_MODEL ?? "gpt-4.1-mini";

  if (!apiKey) {
    return { narrative: "AI narrative unavailable. Using deterministic Demo Intelligence Engine output.", usedAi: false };
  }

  try {
    const response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        messages: [
          {
            role: "system",
            content:
              "You are an executive briefing assistant. Summarize provided facts only. Do not change numeric facts or invent sources.",
          },
          {
            role: "user",
            content: `Question: ${input.question}\nFacts: ${input.factualSummary}\nRelevant number: ${input.relevantNumber}\nRecommended next action: ${input.recommendedNextAction ?? "None"}`,
          },
        ],
      }),
    });

    if (!response.ok) {
      return { narrative: "AI narrative request failed. Falling back to deterministic local narrative.", usedAi: false };
    }

    const payload = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };

    const content = payload.choices?.[0]?.message?.content?.trim();
    if (!content) {
      return { narrative: "AI narrative returned no text. Falling back to deterministic local narrative.", usedAi: false };
    }

    return { narrative: content, usedAi: true };
  } catch {
    return { narrative: "AI narrative call failed. Falling back to deterministic local narrative.", usedAi: false };
  }
}

export function combineNarrative(answer: TitanAnswer, narrative: string, usedAi: boolean) {
  return {
    ...answer,
    answer: usedAi ? `${answer.answer} ${narrative}` : answer.answer,
    narrativeSource: usedAi ? "AI Narrative" : "Local Engine",
  } as TitanAnswer;
}
