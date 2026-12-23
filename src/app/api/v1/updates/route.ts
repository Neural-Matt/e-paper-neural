import { actorRoute } from "@/server/http";
import { listUpdates, submitSchema, submitUpdate, updateFacts } from "@/server/updates";

export const GET = actorRoute(async (request, db, actor) => {
  const facts = new URL(request.url).searchParams.get("facts");
  return facts ? updateFacts(db, actor, facts) : listUpdates(db, actor);
});
export const POST = actorRoute(async (request, db, actor) => submitUpdate(db, actor, submitSchema.parse(await request.json())));
