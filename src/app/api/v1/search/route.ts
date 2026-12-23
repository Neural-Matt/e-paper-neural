import { actorRoute, limit } from "@/server/http";
import { searchEverything } from "@/server/knowledge";

export const GET = actorRoute(async (request, db, actor) => {
  await limit(db, `search:${actor.membershipId}`, 60, 60);
  return { results: await searchEverything(db, actor, (new URL(request.url).searchParams.get("q") ?? "").slice(0, 200)) };
});
