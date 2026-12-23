import { periodSchema, savePeriod } from "@/server/contracts";
import { actorRoute } from "@/server/http";

export const POST = actorRoute(async (request, db, actor) => savePeriod(db, actor, periodSchema.parse(await request.json())));
