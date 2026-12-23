import { actorRoute } from "@/server/http";
import { convertMessage, convertSchema } from "@/server/messages";

export const POST = actorRoute(async (request, db, actor) => convertMessage(db, actor, convertSchema.parse(await request.json())));
