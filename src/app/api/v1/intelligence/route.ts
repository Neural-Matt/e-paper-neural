import { actorRoute, limit } from "@/server/http";
import { findInsights, gather } from "@/server/intelligence";

export const GET = actorRoute(async (_request, db, actor) => {
  await limit(db, `intelligence:${actor.membershipId}`, 30, 60);
  const found = await gather(db, actor);
  return { ...found, insights: findInsights(found.facts) };
});
