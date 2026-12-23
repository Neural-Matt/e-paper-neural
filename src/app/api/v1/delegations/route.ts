import { z } from "zod";
import { createDelegation, delegationSchema, listDelegations, revokeDelegation } from "@/server/flow";
import { actorRoute } from "@/server/http";

export const GET = actorRoute(async (_request, db, actor) => ({ delegations: await listDelegations(db, actor) }));
export const POST = actorRoute(async (request, db, actor) => createDelegation(db, actor, delegationSchema.parse(await request.json())));
export const DELETE = actorRoute(async (request, db, actor) => revokeDelegation(db, actor, z.object({ id: z.string().min(1).max(100) }).parse(await request.json()).id));
