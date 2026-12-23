import { readPolicy, savePolicy } from "@/server/admin";
import { actorRoute } from "@/server/http";
import { policySchema } from "@/server/policy";

export const GET = actorRoute((_request, db, actor) => readPolicy(db, actor));
export const PUT = actorRoute(async (request, db, actor) => savePolicy(db, actor, policySchema.parse(await request.json())));
