import { actOnFlag, flagActionSchema, listFlags, raiseFlag, raiseSchema } from "@/server/flags";
import { actorRoute } from "@/server/http";
import { getPolicy } from "@/server/policy";
import { withTenant } from "@/server/tenancy";

export const GET = actorRoute(async (_request, db, actor) => ({
  issues: await listFlags(db, actor),
  sla: (await withTenant(db, actor, (tx) => getPolicy(tx, actor.tenantId))).policy.sla,
}));
export const POST = actorRoute(async (request, db, actor) => raiseFlag(db, actor, raiseSchema.parse(await request.json())));
export const PATCH = actorRoute(async (request, db, actor) => actOnFlag(db, actor, flagActionSchema.parse(await request.json())));
