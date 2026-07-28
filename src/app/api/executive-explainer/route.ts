import { NextResponse } from "next/server";
import { demoDataBundle } from "@/data/demo-data";
import { answerExecutiveQuestion } from "@/lib/local-qa";
import { generateSignals } from "@/lib/signal-engine";
import { combineNarrative, generateOptionalAiNarrative } from "@/lib/ai-explainer";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { question?: string };
    const question = body.question?.trim();

    if (!question) {
      return NextResponse.json({ error: "Question is required." }, { status: 400 });
    }

    const signals = generateSignals(demoDataBundle);
    const localAnswer = answerExecutiveQuestion(question, demoDataBundle, signals);

    const ai = await generateOptionalAiNarrative({
      question,
      factualSummary: localAnswer.factualSummary,
      relevantNumber: localAnswer.relevantNumber,
      recommendedNextAction: localAnswer.recommendedNextAction,
    });

    const response = combineNarrative(localAnswer, ai.narrative, ai.usedAi);

    return NextResponse.json({
      answer: response,
      notes: {
        factualMode: "Deterministic facts from local signal engine",
        narrativeMode: response.narrativeSource,
      },
    });
  } catch {
    return NextResponse.json({ error: "Failed to process executive explanation request." }, { status: 500 });
  }
}
