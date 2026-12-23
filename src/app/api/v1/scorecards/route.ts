import { z } from "zod";
import { actorRoute } from "@/server/http";
import { deleteScorecard, listScorecards, saveScorecard, scorecardSchema } from "@/server/kpis";

export const GET = actorRoute(async (_request, db, actor) => ({ scorecards: await listScorecards(db, actor) }));
export const POST = actorRoute(async (request, db, actor) => saveScorecard(db, actor, scorecardSchema.parse(await request.json())));
export const DELETE = actorRoute(async (request, db, actor) => deleteScorecard(db, actor, z.object({ id: z.string().min(1).max(100) }).parse(await request.json()).id));
