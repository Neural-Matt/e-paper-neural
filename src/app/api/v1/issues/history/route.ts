import { flagHistory } from "@/server/flags";
import { actorRoute } from "@/server/http";

export const GET = actorRoute(async (request, db, actor) => ({ events: await flagHistory(db, actor, new URL(request.url).searchParams.get("id") ?? "") }));
