import { handleRequest, listRequests, requestSchema } from "@/server/flow";
import { actorRoute } from "@/server/http";

export const GET = actorRoute(async (request, db, actor) => listRequests(db, actor, new URL(request.url).searchParams.get("id") ?? undefined));
export const POST = actorRoute(async (request, db, actor) => handleRequest(db, actor, requestSchema.parse(await request.json())));
