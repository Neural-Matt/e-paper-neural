import { changePack, clientPacks, packSchema } from "@/server/contracts";
import { actorRoute } from "@/server/http";

/** Reports shared with the signed-in client. */
export const GET = actorRoute(async (_request, db, actor) => ({ packs: await clientPacks(db, actor) }));
export const POST = actorRoute(async (request, db, actor) => changePack(db, actor, packSchema.parse(await request.json())));
