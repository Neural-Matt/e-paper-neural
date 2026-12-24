import { afterEach, describe, expect, it, vi } from "vitest";
import { AiLimitError, chatCompletion } from "@/lib/ai-provider";

const config = (model: string) => ({ baseUrl: "https://ai.example/v1", model, apiKey: "k", source: "env" as const });
const reply = (status: number, content = "") => vi.fn(async (_url: string, _init: RequestInit) => new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status }));
const ask = (model = "plain") => chatCompletion(config(model), [{ role: "user", content: "hi" }], { maxTokens: 20 });
afterEach(() => vi.unstubAllGlobals());

describe("AI provider", () => {
  it("gives models that think first room to answer, and leaves others alone", async () => {
    const fetch = reply(200, "ready");
    vi.stubGlobal("fetch", fetch);
    expect(await ask("openai/gpt-oss-120b")).toBe("ready");
    expect(await ask()).toBe("ready");
    const [thinking, plain] = fetch.mock.calls.map(([, init]) => JSON.parse(String(init.body)));
    expect(thinking).toMatchObject({ max_tokens: 420, reasoning_effort: "low" });
    expect(plain.max_tokens).toBe(20);
    expect(plain).not.toHaveProperty("reasoning_effort");
  });
  it("reports an empty reply as a failure", async () => {
    vi.stubGlobal("fetch", reply(200, "<think>hmm</think>"));
    await expect(ask()).rejects.toThrow("empty reply");
  });
  it.each([429, 413])("says when the allowance is used up (%i)", async (status) => {
    vi.stubGlobal("fetch", reply(status));
    await expect(ask()).rejects.toBeInstanceOf(AiLimitError);
  });
});
