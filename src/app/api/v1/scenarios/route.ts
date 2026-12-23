import { z } from "zod";
import { deleteScenario, listScenarios, saveScenario, scenarioSchema } from "@/server/briefs";
import { actorRoute } from "@/server/http";

export const GET = actorRoute(async (_request, db, actor) => ({ scenarios: await listScenarios(db, actor) }));
export const POST = actorRoute(async (request, db, actor) => saveScenario(db, actor, scenarioSchema.parse(await request.json())));
export const DELETE = actorRoute(async (request, db, actor) => deleteScenario(db, actor, z.object({ id: z.string().min(1).max(100) }).parse(await request.json()).id));
