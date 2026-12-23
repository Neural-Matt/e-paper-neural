import { z } from "zod";
import { resolveAiConfig } from "@/lib/ai-provider";
import { actorRoute, limit } from "@/server/http";
import { ask, askSchema } from "@/server/intelligence";
import { assertPublicUrl } from "@/server/route-guard";
import { requireCapability } from "@/server/tenancy";

const configSchema = z.object({ baseUrl: z.string().max(500), model: z.string().max(200).default(""), apiKey: z.string().max(1000).default("") }).partial();
export const POST = actorRoute(async (request, db, actor) => {
  requireCapability(actor, "ai.use");
  await limit(db, `ai:${actor.membershipId}`, 30, 60);
  const { config, ...input } = askSchema.extend({ config: configSchema.nullish() }).parse(await request.json()), resolved = resolveAiConfig(config);
  if (resolved?.source === "settings") await assertPublicUrl(resolved.baseUrl);
  return ask(db, actor, input, resolved);
});
