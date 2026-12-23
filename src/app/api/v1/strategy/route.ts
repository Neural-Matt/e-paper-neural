import { actorRoute } from "@/server/http";
import { listStrategy, reviewSchema, reviewStrategy, saveStrategy, strategySchema } from "@/server/strategy";

export const GET = actorRoute(async (_request, db, actor) => ({ items: await listStrategy(db, actor) }));
export const POST = actorRoute(async (request, db, actor) => saveStrategy(db, actor, strategySchema.parse(await request.json())));
export const PATCH = actorRoute(async (request, db, actor) => reviewStrategy(db, actor, reviewSchema.parse(await request.json())));
