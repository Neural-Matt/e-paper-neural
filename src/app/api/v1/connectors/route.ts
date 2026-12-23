import { z } from "zod";
import { connectorSchema, listConnectors, runNow, saveConnector } from "@/server/connect";
import { actorRoute, limit } from "@/server/http";

export const maxDuration = 60;
export const GET = actorRoute(async (_request, db, actor) => ({ connectors: await listConnectors(db, actor) }));
export const POST = actorRoute(async (request, db, actor) => saveConnector(db, actor, connectorSchema.parse(await request.json())));
/** Fetches from the other system now, and reports what really happened. */
export const PATCH = actorRoute(async (request, db, actor) => {
  await limit(db, `connector:${actor.membershipId}`, 10, 60);
  return { run: await runNow(db, actor, z.object({ id: z.string().min(1).max(100) }).parse(await request.json()).id) };
});
